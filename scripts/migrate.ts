/** Applies new database migrations. Vercel runs this before each build; locally, npm run db:setup does it. */
import { migrate } from "drizzle-orm/node-postgres/migrator";

if (process.env.VERCEL && process.env.DATABASE_URL) {
  const { db } = await import("../src/db");
  await migrate(db, { migrationsFolder: "drizzle" });
  console.log("Migrations applied.");
  process.exit(0);
}
