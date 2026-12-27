import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, like, lte } from "drizzle-orm";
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

/** Links already sent keep working until they expire, so a new one never cuts off a friend. */
export async function shareCart(host: User) {
  const code = randomBytes(18).toString("base64url");
  await db.transaction(async (tx) => {
    await tx.delete(tokens).where(and(eq(tokens.userId, host.id), like(tokens.tokenHash, "group:%"), lte(tokens.expiresAt, new Date())));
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

/** Whether a link is live, checked before asking a visitor to log in. */
export const linkIsLive = (code: string) => hostOf(code).then(() => true, () => false);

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
    db.select().from(cartItems).where(eq(cartItems.userId, host.id)),
  ]);
  const isHost = host.id === guest.id;
  return { host: host.name.split(" ")[0], city: host.city, cart, results, isHost,
    mine: mine.filter((line) => isHost || friendShare(line, guest.id) > 0).map((line) => line.dishId) };
}

export async function addToGroup(code: string, guest: User, dishId: string, quantity: number) {
  const host = await hostOf(code);
  const [dish] = await db.select().from(dishes).where(eq(dishes.id, dishId));
  if (!dish) throw new AppError("DISH_NOT_FOUND", `No dish has the id ${dishId}.`, 404);
  const problem = dishProblem(dish, bothOf(host, guest));
  if (problem) throw new AppError(problem.code, problem.message.replace("this user's", "your group's"), 422);
  return addToCart(host, dishId, quantity, { addedBy: host.id === guest.id ? undefined : guest.id });
}

/** Portions of this line a friend added and can take back. Lines from before counts were kept fall back to who added them. */
function friendShare(line: typeof cartItems.$inferSelect, friendId: string) {
  const added = line.friendQuantities[friendId] ?? (line.addedBy === friendId ? line.quantity : 0);
  return Math.min(added, line.quantity);
}

/** A friend can take back portions they added, even on a line the host started. The host can take back anything. */
export async function removeFromGroup(code: string, guest: User, dishId: string) {
  const host = await hostOf(code);
  return db.transaction(async (tx) => {
    const owner = await lockUser(tx, host.id);
    const line = and(eq(cartItems.userId, host.id), eq(cartItems.dishId, dishId));
    const [item] = await tx.select().from(cartItems).where(line);
    const share = item && (host.id === guest.id ? item.quantity : friendShare(item, guest.id));
    if (!item || !share) throw new AppError("NOT_YOURS", "You can only remove dishes you added.", 403);
    if (item.quantity === 1) await tx.delete(cartItems).where(line);
    else {
      const friendQuantities = { ...item.friendQuantities };
      if (host.id !== guest.id) friendQuantities[guest.id] = share - 1;
      if (!friendQuantities[guest.id]) delete friendQuantities[guest.id];
      await tx.update(cartItems).set({ quantity: item.quantity - 1, friendQuantities }).where(line);
    }
    return getCart(owner, tx);
  });
}
