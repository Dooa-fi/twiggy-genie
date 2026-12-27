import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db, type Db } from "@/db";
import { cartItems, carts, dishes, restaurants, users, type User } from "@/db/schema";
import { AppError } from "./errors";
import { etaMinutes } from "./geo";
import { dishProblem, untrackedAllergens } from "./guardrails";
import { rupees } from "./money";
import { deliveryLoad, DELIVERY_LIMIT, MAX_QUANTITY } from "./capacity";

export { MAX_QUANTITY };

export function assertCapacity(cart: Cart) {
  for (const place of cart.restaurants) {
    if (deliveryLoad(cart.items, place.restaurant_id) > MAX_QUANTITY) {
      throw new AppError("TOO_MANY", DELIVERY_LIMIT, 422);
    }
  }
}
/** Each restaurant is a separate delivery, so a cart is kept to a few. */
export const MAX_RESTAURANTS = 3;

/** Loads the cart and re-checks every dish, because the profile may have changed since it was added. */
export async function getCart(user: User, tx: Db = db) {
  const rows = await tx.select().from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(cartItems.userId, user.id))
    .orderBy(asc(cartItems.createdAt), asc(dishes.id));

  // Friends who added from a group link, by first name.
  const friendIds = [...new Set(rows.flatMap(({ cart_items: i }) => [...Object.keys(i.friendQuantities), ...(i.addedBy ? [i.addedBy] : [])]))];
  const names = new Map(friendIds.length
    ? (await tx.select({ id: users.id, name: users.name }).from(users).where(inArray(sql`${users.id}::text`, friendIds))).map((u) => [u.id, u.name.split(" ")[0]])
    : []);
  const items = rows.map(({ cart_items: item, dishes: dish, restaurants: restaurant }) => ({
    dish_id: dish.id,
    restaurant_id: dish.restaurantId,
    name: dish.name,
    veg_type: dish.vegType,
    spice_level: dish.spiceLevel,
    allergens: dish.allergens,
    price: dish.price,
    quantity: item.quantity,
    line_total: dish.price * item.quantity,
    cooking_note: item.cookingNote,
    /** First names of friends who added it from a group link. */
    added_by: [...new Set([item.addedBy, ...Object.keys(item.friendQuantities)])].flatMap((id) => (id && names.get(id)) || []).join(", ") || null,
    added_at: item.createdAt.toISOString(),
    problem: restaurant.city !== user.city
      ? `${restaurant.name} cannot deliver to ${user.city}.`
      : dishProblem(dish, user)?.message ?? null,
  }));
  const total = items.reduce((sum, item) => sum + item.line_total, 0);

  // One entry per restaurant, in the order they were first added.
  const places = [...new Map(rows.map((r) => [r.restaurants.id, r.restaurants])).values()].map((r) => ({
    restaurant_id: r.id,
    name: r.name,
    is_open: r.isOpen,
    subtotal: items.filter((i) => i.restaurant_id === r.id).reduce((sum, i) => sum + i.line_total, 0),
    // The slowest dish decides when the food can leave the kitchen.
    eta_minutes: etaMinutes(Math.max(...rows.filter((row) => row.restaurants.id === r.id).map((row) => row.dishes.prepMinutes)), r, user),
  }));

  const warnings = items.flatMap((item) => (item.problem ? [item.problem] : []));
  for (const place of places) if (!place.is_open) warnings.push(`${place.name} is closed and can't take orders.`);
  if (places.length > 1) warnings.push(`This comes as ${places.length} separate deliveries, one from each restaurant.`);
  if (user.budget !== null && total > user.budget) warnings.push(`${rupees(total)} is over the saved budget of ${rupees(user.budget)}.`);
  const untracked = untrackedAllergens(user.allergens);
  if (untracked.length > 0 && items.length > 0) {
    warnings.push(`Restaurants don't label ${untracked.join(", ")}, so we can't guarantee these dishes are free of it.`);
  }

  return {
    restaurants: places,
    items,
    total,
    // When everything has arrived.
    eta_minutes: places.length > 0 ? Math.max(...places.map((p) => p.eta_minutes)) : null,
    warnings,
  };
}
export type Cart = Awaited<ReturnType<typeof getCart>>;

/** Makes this user's cart and order changes run one at a time. */
export async function lockUser(tx: Db, userId: string) {
  // Read the profile after acquiring the lock. A concurrent allergy edit may have just committed.
  const [current] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
  if (!current) throw new AppError("UNAUTHORIZED", "This account no longer exists.", 401);
  return current;
}

type AddOptions = { cookingNote?: string; replaceCart?: boolean; addedBy?: string };

export async function addToCart(owner: User, dishId: string, quantity: number, options: AddOptions = {}) {
  return db.transaction(async (tx) => {
    const user = await lockUser(tx, owner.id);

    const [row] = await tx.select().from(dishes)
      .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
      .where(eq(dishes.id, dishId));
    if (!row) throw new AppError("DISH_NOT_FOUND", `No dish has the id ${dishId}.`, 404);
    const { dishes: dish, restaurants: restaurant } = row;

    const problem = dishProblem(dish, user);
    if (problem) throw new AppError(problem.code, problem.message, 422);
    if (!restaurant.isOpen) throw new AppError("RESTAURANT_CLOSED", `${restaurant.name} is closed and can't take orders.`, 409);
    if (restaurant.city !== user.city) {
      throw new AppError("OUT_OF_RANGE", `${restaurant.name} is in ${restaurant.city} and can't deliver to ${user.city}.`, 409);
    }

    if (options.replaceCart) await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
    const inCart = await tx.selectDistinct({ id: dishes.restaurantId }).from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .where(eq(cartItems.userId, user.id));
    if (inCart.length >= MAX_RESTAURANTS && !inCart.some((r) => r.id === restaurant.id)) {
      throw new AppError("TOO_MANY_RESTAURANTS", `One order can come from at most ${MAX_RESTAURANTS} restaurants.`, 409);
    }

    await tx.insert(carts).values({ userId: user.id }).onConflictDoNothing();
    const friend = options.addedBy;
    await tx.insert(cartItems)
      .values({ userId: user.id, dishId, quantity, cookingNote: options.cookingNote || null, addedBy: friend, friendQuantities: friend ? { [friend]: quantity } : {} })
      .onConflictDoUpdate({
        target: [cartItems.userId, cartItems.dishId],
        set: {
          quantity: sql`${cartItems.quantity} + ${quantity}`,
          ...(options.cookingNote ? { cookingNote: options.cookingNote } : {}),
          ...(friend ? { friendQuantities: sql`${cartItems.friendQuantities} || jsonb_build_object(${friend}::text, coalesce((${cartItems.friendQuantities} ->> ${friend})::int, 0) + ${quantity})` } : {}),
        },
      });
    const cart = await getCart(user, tx);
    assertCapacity(cart); // Roll back the entire mutation, including replaceCart.
    return cart;
  });
}

export async function updateCartItem(owner: User, dishId: string, { quantity, cooking_note }: { quantity?: number; cooking_note?: string }) {
  if (quantity === undefined && cooking_note === undefined) throw new AppError("EMPTY_UPDATE", "Provide quantity or cooking_note.");
  return db.transaction(async (tx) => {
    const user = await lockUser(tx, owner.id);
    if (quantity !== undefined && quantity > 0) {
      const cart = await getCart(user, tx);
      const item = cart.items.find((i) => i.dish_id === dishId);
      if (item && quantity > item.quantity) {
        item.quantity = quantity;
        assertCapacity(cart);
        if (item.problem) throw new AppError("UNSAFE_CART", item.problem, 422);
        if (!cart.restaurants.find((r) => r.restaurant_id === item.restaurant_id)?.is_open) {
          throw new AppError("RESTAURANT_CLOSED", "This restaurant is closed.", 409);
        }
      }
    }
    const line = and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId));
    const changed = quantity === 0
      ? await tx.delete(cartItems).where(line).returning()
      : await tx.update(cartItems).set({ quantity, cookingNote: cooking_note === undefined ? undefined : cooking_note || null }).where(line).returning();
    if (changed.length === 0) throw new AppError("NOT_IN_CART", `Dish ${dishId} is not in the cart.`, 404);
    return getCart(user, tx);
  });
}

export async function clearCart(user: User) {
  return db.transaction(async (tx) => {
    const current = await lockUser(tx, user.id);
    await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
    return getCart(current, tx);
  });
}
