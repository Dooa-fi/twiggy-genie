import { createHash, randomBytes } from "node:crypto";
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";
import { db, type Db } from "@/db";
import { cartItems, confirmations, orderItems, orders, restaurants, type User } from "@/db/schema";
import { assertCapacity, getCart, lockUser, type Cart } from "./cart";
import { AppError } from "./errors";
import { askAgainReasons } from "./guardrails";
import { canCancel, orderStatus, orderTimeline } from "./tracking";

export const CONFIRMATION_MINUTES = 10;

const newId = (prefix: string) => `${prefix}_${randomBytes(12).toString("base64url")}`;

/** A fingerprint of exactly what the user was shown. Any change makes the confirmation useless. */
function hashCart(cart: Cart, user: User): string {
  const lines = cart.items.map((i) => JSON.stringify([i.dish_id, i.quantity, i.price, i.cooking_note])).sort();
  return createHash("sha256").update(JSON.stringify([lines, user.address, user.city, user.lat, user.lng, user.budget, user.diet, user.allergens])).digest("hex");
}

/** Everything that must be true to order this cart. Runs at preview and again at placement. */
function assertOrderable(cart: Cart) {
  assertCapacity(cart);
  if (cart.items.length === 0) throw new AppError("CART_EMPTY", "The cart is empty.");
  const closed = cart.restaurants.find((r) => !r.is_open);
  if (closed) throw new AppError("RESTAURANT_CLOSED", `${closed.name} is closed and can't take orders.`, 409);
  const unsafe = cart.items.find((item) => item.problem);
  if (unsafe) throw new AppError("UNSAFE_CART", `${unsafe.problem} Remove it before ordering.`, 422, { dish_id: unsafe.dish_id });
}

async function createConfirmation(tx: Db, user: User, cartHash: string, total: number, reasons: string[], isSecondAsk: boolean) {
  const [row] = await tx.insert(confirmations).values({
    id: newId("cnf"),
    userId: user.id,
    cartHash,
    total,
    askAgainReasons: reasons,
    isSecondAsk,
    expiresAt: new Date(Date.now() + CONFIRMATION_MINUTES * 60_000),
  }).returning();
  return row;
}

/** Shows what will be ordered and issues the confirmation id that placeOrder needs. */
export async function previewOrder(owner: User, maxTotal?: number) {
  return db.transaction(async (tx) => {
    const user = await lockUser(tx, owner.id);
    return previewLocked(tx, user, maxTotal);
  });
}

async function previewLocked(tx: Db, user: User, maxTotal?: number) {
  const cart = await getCart(user, tx);
  assertOrderable(cart);

  const limits = [user.budget, maxTotal].filter((n): n is number => typeof n === "number");
  const budget = limits.length > 0 ? Math.min(...limits) : null;
  const reasons = askAgainReasons(cart.total, budget);
  // A newer preview supersedes all older ids, including any pending second approval.
  await tx.update(confirmations).set({ usedAt: new Date() })
    .where(and(eq(confirmations.userId, user.id), isNull(confirmations.usedAt)));
  const confirmation = await createConfirmation(tx, user, hashCart(cart, user), cart.total, reasons, false);

  return {
    confirmation_id: confirmation.id,
    expires_at: confirmation.expiresAt.toISOString(),
    cart,
    delivery_address: `${user.address}, ${user.city}`,
    needs_second_confirmation: reasons.length > 0,
    second_confirmation_reasons: reasons,
  };
}

/**
 * Places the order, or throws. There is no path here without a valid confirmation.
 * A cart with several restaurants becomes one order per restaurant, all or nothing. The first
 * one is returned with the rest in `other_orders`.
 */
export async function placeOrder(owner: User, confirmationId: string) {
  const result = await db.transaction(async (tx) => {
    const user = await lockUser(tx, owner.id);

    const [confirmation] = await tx.select().from(confirmations)
      .where(and(eq(confirmations.id, confirmationId), eq(confirmations.userId, user.id)));
    if (!confirmation) throw new AppError("CONFIRMATION_INVALID", "That confirmation id is not valid. Call preview_order first.", 409);
    if (confirmation.usedAt) throw new AppError("CONFIRMATION_USED", "That confirmation id was already used.", 409);
    if (confirmation.expiresAt <= new Date()) throw new AppError("CONFIRMATION_EXPIRED", "That confirmation id has expired. Preview the order again.", 409);

    const cart = await getCart(user, tx);
    assertOrderable(cart);
    if (hashCart(cart, user) !== confirmation.cartHash) {
      throw new AppError("CART_CHANGED", "The cart or profile changed after the preview. Preview the order again.", 409);
    }

    await tx.update(confirmations).set({ usedAt: new Date() }).where(eq(confirmations.id, confirmation.id));

    // Large or over-budget orders need a second yes, which gets its own confirmation id.
    if (confirmation.askAgainReasons.length > 0 && !confirmation.isSecondAsk) {
      const second = await createConfirmation(tx, user, confirmation.cartHash, cart.total, confirmation.askAgainReasons, true);
      return { askAgain: second };
    }

    const orderIds: string[] = [];
    for (const place of cart.restaurants) {
      const [order] = await tx.insert(orders).values({
        id: newId("ord"),
        userId: user.id,
        restaurantId: place.restaurant_id,
        confirmationId: confirmation.id,
        total: place.subtotal,
        address: `${user.address}, ${user.city}`,
        etaMinutes: place.eta_minutes,
      }).returning();
      await tx.insert(orderItems).values(
        cart.items.filter((i) => i.restaurant_id === place.restaurant_id)
          .map((i) => ({ orderId: order.id, dishId: i.dish_id, cookingNote: i.cooking_note, name: i.name, price: i.price, quantity: i.quantity })),
      );
      orderIds.push(order.id);
    }
    await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
    return { orderIds };
  });

  // Thrown after the commit so the second confirmation is saved.
  if (result.askAgain) {
    throw new AppError(
      "ASK_AGAIN",
      `Not placed yet. ${result.askAgain.askAgainReasons.join(" ")} Ask the user once more, and only if they say yes, call place_order with the new confirmation id.`,
      409,
      { confirmation_id: result.askAgain.id, expires_at: result.askAgain.expiresAt.toISOString(), total: result.askAgain.total },
    );
  }
  const [first, ...others] = await Promise.all(result.orderIds.map((id) => getOrder(owner, id)));
  return { ...first, other_orders: others };
}

type OrderRow = { orders: typeof orders.$inferSelect; restaurants: typeof restaurants.$inferSelect };

function publicOrder({ orders: order, restaurants: restaurant }: OrderRow, items: (typeof orderItems.$inferSelect)[]) {
  const status = orderStatus(order);
  return {
    order_id: order.id,
    status,
    can_cancel: canCancel(status),
    restaurant: { restaurant_id: restaurant.id, name: restaurant.name },
    items: items.map((i) => ({ dish_id: i.dishId, cooking_note: i.cookingNote, name: i.name, price: i.price, quantity: i.quantity })),
    total: order.total,
    delivery_address: order.address,
    eta_minutes: order.etaMinutes,
    placed_at: order.placedAt.toISOString(),
    timeline: orderTimeline(order),
  };
}
export type Order = ReturnType<typeof publicOrder>;

async function loadOrders(user: User, limit: number, orderId?: string): Promise<Order[]> {
  const rows = await db.select().from(orders)
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(and(eq(orders.userId, user.id), orderId ? eq(orders.id, orderId) : undefined))
    .orderBy(desc(orders.placedAt)).limit(limit);
  if (rows.length === 0) return [];
  const items = await db.select().from(orderItems).where(inArray(orderItems.orderId, rows.map((r) => r.orders.id)));
  return rows.map((row) => publicOrder(row, items.filter((item) => item.orderId === row.orders.id)));
}

export const listOrders = (user: User, limit = 10) => loadOrders(user, limit);

/** One order, or the latest one when no id is given. */
export async function getOrder(user: User, orderId?: string): Promise<Order> {
  const [order] = await loadOrders(user, 1, orderId);
  if (!order) throw new AppError("ORDER_NOT_FOUND", orderId ? `No order of yours has the id ${orderId}.` : "There are no orders yet.", 404);
  return order;
}

export async function cancelOrder(user: User, orderId: string): Promise<Order> {
  await db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, user.id))).for("update");
    if (!order) throw new AppError("ORDER_NOT_FOUND", `No order of yours has the id ${orderId}.`, 404);
    const status = orderStatus(order);
    if (!canCancel(status)) {
      throw new AppError("TOO_LATE_TO_CANCEL", `This order is ${status.toLowerCase().replaceAll("_", " ")} and can't be cancelled.`, 409, { status });
    }
    await tx.update(orders).set({ cancelledAt: new Date() }).where(eq(orders.id, orderId));
  });
  return getOrder(user, orderId);
}

/** The dish this user orders most, for "your usual". */
export async function getUsual(user: User) {
  const times = count(orderItems.orderId);
  const [usual] = await db.select({ dish_id: orderItems.dishId, name: orderItems.name, restaurant: restaurants.name, times })
    .from(orderItems)
    .innerJoin(orders, eq(orderItems.orderId, orders.id))
    .innerJoin(restaurants, eq(orders.restaurantId, restaurants.id))
    .where(and(eq(orders.userId, user.id), isNull(orders.cancelledAt)))
    .groupBy(orderItems.dishId, orderItems.name, restaurants.name)
    .orderBy(desc(times)).limit(1);
  return usual ?? null;
}
