import { execFileSync } from "node:child_process";
import { Client } from "pg";

/** Creates and seeds a separate test database once per run. */
export default async function setup() {
  const url = new URL(process.env.TEST_DATABASE_URL ?? "postgres://twiggy:twiggy@127.0.0.1:5433/twiggy_test");
  const name = url.pathname.slice(1);
  if (!/^[a-zA-Z0-9_]+$/.test(name)) throw new Error("Use a simple test database name.");
  const admin = new Client({ connectionString: Object.assign(new URL(url), { pathname: "/postgres" }).toString() });
  await admin.connect();
  const { rowCount } = await admin.query("select 1 from pg_database where datname = $1", [name]);
  if (rowCount === 0) await admin.query(`create database "${name}"`);
  await admin.end();
  execFileSync(process.execPath, ["--import", "tsx", "scripts/setup-db.ts"], { env: { ...process.env, DATABASE_URL: url.toString() }, stdio: "inherit" });
}
