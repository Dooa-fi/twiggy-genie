import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

/** Matches docker-compose.yml, so local development needs no configuration. */
const LOCAL_DATABASE_URL = "postgres://twiggy:twiggy@127.0.0.1:5433/twiggy";

const globalForDb = globalThis as { pool?: Pool };

// Reuse one pool across hot reloads in development.
const pool = (globalForDb.pool ??= new Pool({
  connectionString: process.env.DATABASE_URL || LOCAL_DATABASE_URL,
  max: 5,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 8_000,
}));

export const db = drizzle(pool, { schema });

/** Either the database or an open transaction. */
export type Db = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
