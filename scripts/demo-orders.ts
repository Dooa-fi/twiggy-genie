import { and, eq, inArray, like } from "drizzle-orm";
import { db } from "../src/db";
import { confirmations, dishes, orderItems, orders, restaurants, type User } from "../src/db/schema";
import { etaMinutes } from "../src/lib/geo";
import { dishProblem } from "../src/lib/guardrails";

const DAYS = 360;

/** The same "random" numbers every time, so the demo looks the same on every computer. */
function dice(seed: number) {
  return () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
}

/** Gives a demo login a year of made-up past orders, so its order history has something to show. Runs once per login. */
export async function addDemoOrders(user: User, seed: number) {
  const [already] = await db.select().from(orders).where(and(eq(orders.userId, user.id), like(orders.id, "ord_demo_%"))).limit(1);
  if (already) return;

  const roll = dice(seed);
  const pick = <T>(list: T[]) => list[Math.floor(roll() * list.length)];
  const places = await db.select().from(restaurants).where(and(eq(restaurants.city, user.city), eq(restaurants.isOpen, true))).orderBy(restaurants.id);
  const menu = (await db.select().from(dishes).where(inArray(dishes.restaurantId, places.map((p) => p.id))).orderBy(dishes.id))
    .filter((dish) => !dishProblem(dish, user)); // even the past follows their diet and allergies
  const favourite = pick(menu);

  for (let day = DAYS; day > 1; day--) {
    // Quiet at first, then a habit, with more on weekends.
    const date = new Date(Date.now() - day * 86_400_000);
    const weekend = [0, 5, 6].includes(date.getUTCDay());
    if (roll() > (weekend ? 0.45 : 0.2) * (1.2 - day / DAYS)) continue;

    const main = roll() < 0.25 ? favourite : pick(menu);
    const place = places.find((p) => p.id === main.restaurantId)!;
    const sides = menu.filter((d) => d.restaurantId === place.id && d.id !== main.id);
    const lines = [{ dish: main, quantity: roll() < 0.7 ? 1 : 2 + Math.floor(roll() * 3) }];
    if (roll() < 0.45 && sides.length > 0) lines.push({ dish: pick(sides), quantity: roll() < 0.8 ? 1 : 3 });

    const total = lines.reduce((sum, { dish, quantity }) => sum + dish.price * quantity, 0);
    const placedAt = new Date(date.setUTCHours(roll() < 0.4 ? 7 : 14, Math.floor(roll() * 60))); // lunch or dinner in India
    const [id, confirmationId] = [`ord_demo_${user.id}_${day}`, `cnf_demo_${user.id}_${day}`];
    await db.insert(confirmations).values({ id: confirmationId, userId: user.id, cartHash: "demo", total, askAgainReasons: [], expiresAt: placedAt, usedAt: placedAt });
    await db.insert(orders).values({ id, userId: user.id, restaurantId: place.id, confirmationId, total, address: `${user.address}, ${user.city}`, etaMinutes: etaMinutes(main.prepMinutes, user, place), placedAt });
    await db.insert(orderItems).values(lines.map(({ dish, quantity }) => ({ orderId: id, dishId: dish.id, name: dish.name, price: dish.price, quantity })));
  }
}
