import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, like } from "drizzle-orm";
import { db } from "@/db";
import { cartItems, dishes, tokens, users, type Diet, type User } from "@/db/schema";
import { addToCart, getCart, lockUser } from "./cart";
import { AppError } from "./errors";
import { dishProblem, normalizeAllergens } from "./guardrails";
import { searchRestaurants } from "./search";

/**
 * Group orders: the host shares a link, signed-in friends add dishes to the host's cart, and the
 * host previews and confirms as usual. Every add goes through addToCart, which locks the host's
 * row, so concurrent adds queue up. Any add changes the cart and voids an earlier preview.
 */
const HOURS = 3;
// The prefix keeps link hashes apart from MCP tokens, which are bare hex.
const linkHash = (code: string) => "group:" + createHash("sha256").update(code).digest("hex");
const STRICTNESS: Diet[] = ["nonveg", "eggetarian", "veg", "jain"];

/** A new link replaces the host's previous one. */
export async function shareCart(host: User) {
  const code = randomBytes(18).toString("base64url");
  await db.transaction(async (tx) => {
    await tx.delete(tokens).where(and(eq(tokens.userId, host.id), like(tokens.tokenHash, "group:%")));
    await tx.insert(tokens).values({ tokenHash: linkHash(code), userId: host.id, expiresAt: new Date(Date.now() + HOURS * 3_600_000) });
  });
  return code;
}

async function hostOf(code: string): Promise<User> {
  const [row] = await db.select({ user: users }).from(tokens).innerJoin(users, eq(tokens.userId, users.id))
    .where(and(eq(tokens.tokenHash, linkHash(code)), gt(tokens.expiresAt, new Date())));
  if (!row) throw new AppError("GROUP_EXPIRED", "This group link has expired. Ask for a new one.", 404);
  return row.user;
}

/** Food in a shared cart must suit the host, who orders it, and the friend, who eats it. */
const bothOf = (host: User, guest: User): User => ({
  ...host,
  diet: STRICTNESS[Math.max(STRICTNESS.indexOf(host.diet), STRICTNESS.indexOf(guest.diet))],
  allergens: normalizeAllergens([...host.allergens, ...guest.allergens]),
});

export async function viewGroup(code: string, guest: User, query?: string) {
  const host = await hostOf(code);
  const [cart, results, mine] = await Promise.all([
    getCart(host),
    query ? searchRestaurants(bothOf(host, guest), { query, limit: 8 }) : null,
    db.select({ id: cartItems.dishId }).from(cartItems).where(and(eq(cartItems.userId, host.id), host.id === guest.id ? undefined : eq(cartItems.addedBy, guest.id))),
  ]);
  return { host: host.name.split(" ")[0], city: host.city, cart, results, mine: mine.map((m) => m.id), isHost: host.id === guest.id };
}

export async function addToGroup(code: string, guest: User, dishId: string, quantity: number) {
  const host = await hostOf(code);
  const [dish] = await db.select().from(dishes).where(eq(dishes.id, dishId));
  if (!dish) throw new AppError("DISH_NOT_FOUND", `No dish has the id ${dishId}.`, 404);
  const problem = dishProblem(dish, bothOf(host, guest));
  if (problem) throw new AppError(problem.code, problem.message.replace("this user's", "your group's"), 422);
  return addToCart(host, dishId, quantity, { addedBy: host.id === guest.id ? undefined : guest.id });
}

/** A friend can take back one of a dish they added first. The host can take back anything. */
export async function removeFromGroup(code: string, guest: User, dishId: string) {
  const host = await hostOf(code);
  return db.transaction(async (tx) => {
    const owner = await lockUser(tx, host.id);
    const line = and(eq(cartItems.userId, host.id), eq(cartItems.dishId, dishId), host.id === guest.id ? undefined : eq(cartItems.addedBy, guest.id));
    const [item] = await tx.select().from(cartItems).where(line);
    if (!item) throw new AppError("NOT_YOURS", "You can only remove dishes you added.", 403);
    if (item.quantity > 1) await tx.update(cartItems).set({ quantity: item.quantity - 1 }).where(line);
    else await tx.delete(cartItems).where(line);
    return getCart(owner, tx);
  });
}
