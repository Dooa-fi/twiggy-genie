/** Creates the tables, loads the dataset and adds the demo logins. Safe to run again. */
import { config } from "dotenv";
config({ path: [".env.local", ".env"], quiet: true });

import { readFileSync } from "node:fs";
import { eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";

async function main() {
  // Imported here so the env files are loaded before the database connects.
  const { db } = await import("../src/db");
  const { accounts, dishes, restaurants, users } = await import("../src/db/schema");
  const { auth } = await import("../src/lib/auth");
  const { locate } = await import("../src/lib/geo");
  const { addDemoOrders } = await import("./demo-orders");

  const load = (name: string) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
  const excluded = (column: string) => sql.raw(`excluded.${column}`);

  await migrate(db, { migrationsFolder: "drizzle" });

  const restaurantRows = load("restaurants").map((r: Record<string, unknown>) => ({
    ...r, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band,
  }));
  await db.insert(restaurants).values(restaurantRows)
    .onConflictDoUpdate({ target: restaurants.id, set: { isOpen: excluded("is_open"), rating: excluded("rating") } });

  const dishRows = load("dishes").map((d: Record<string, unknown>) => ({
    ...d, restaurantId: d.restaurant_id, vegType: d.veg_type, jainFriendly: d.jain_friendly, spiceLevel: d.spice_level, prepMinutes: d.prep_minutes,
  }));
  for (let i = 0; i < dishRows.length; i += 1000) {
    await db.insert(dishes).values(dishRows.slice(i, i + 1000))
      .onConflictDoUpdate({ target: dishes.id, set: { price: excluded("price"), allergens: excluded("allergens") } });
  }

  // Never create shared accounts with a public password on hosted databases.
  if (process.env.DATABASE_URL) {
    console.log(`Ready: ${restaurantRows.length} restaurants, ${dishRows.length} dishes.`);
    process.exit(0);
  }

  const demo = (name: string, city: "Bengaluru" | "Mumbai" | "Pune", profile: Pick<typeof users.$inferInsert, "diet" | "allergens" | "budget">) => {
    const { area, lat, lng } = locate(city);
    return { name, email: `${name.toLowerCase()}@twiggy.test`, city, address: `12 Demo Street, ${area}`, lat, lng, ...profile };
  };
  await db.insert(users).values([
    demo("Asha", "Bengaluru", { diet: "veg", allergens: ["peanut"], budget: 500 }),
    demo("Jinal", "Mumbai", { diet: "jain", allergens: [], budget: 400 }),
    demo("Rohan", "Pune", { diet: "nonveg", allergens: ["shellfish"], budget: null }),
  ]).onConflictDoNothing();

  const password = await (await auth.$context).password.hash("twiggy-demo");
  const demoUsers = await db.select().from(users).where(inArray(users.email, ["asha@twiggy.test", "jinal@twiggy.test", "rohan@twiggy.test"]));
  for (const [i, user] of demoUsers.sort((a, b) => a.name.localeCompare(b.name)).entries()) {
    const { id } = user;
    const [login] = await db.select().from(accounts).where(eq(accounts.userId, id));
    if (!login) await db.insert(accounts).values({ userId: id, accountId: id, providerId: "credential", password });
    await addDemoOrders(user, 7 + i);
  }

  console.log(`Ready: ${restaurantRows.length} restaurants, ${dishRows.length} dishes, 3 demo logins.`);
  process.exit(0);
}

main().catch((error) => { console.error(error); process.exit(1); });
