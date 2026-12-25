import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { config } from "dotenv";

if (!existsSync(".env") && !existsSync(".env.local")) {
  const secret = randomBytes(32).toString("base64");
  writeFileSync(".env", `BETTER_AUTH_SECRET=${secret}\nSARVAM_API_KEY=\n`, { flag: "wx", mode: 0o600 });
  console.log("Created .env. Add your Sarvam key there for chat and voice.");
}
config({ path: [".env.local", ".env"], quiet: true });

// Avoid seeding an unrelated database or starting the app against a different one.
if (process.env.DATABASE_URL) {
  console.error("Leave DATABASE_URL blank for local Docker. Use npm run db:setup for a configured database.");
  process.exit(1);
}

function run(command, ...args) {
  const result = spawnSync(command, args, { stdio: "inherit" });
  if (result.error) console.error(`Could not run ${command}. Check your PATH.`);
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const docker = spawnSync("docker", ["info"], { encoding: "utf8", timeout: 10_000 });
if (docker.error?.code === "ENOENT") {
  console.error("Install Docker Desktop with Docker Compose and reopen your terminal.");
  process.exit(1);
}
if (/permission denied|operation not permitted/i.test(docker.stderr ?? "") && docker.status !== 0) {
  console.error("Docker access denied. Check that Docker Desktop is open and 'docker info' works in this terminal.");
  process.exit(1);
}
if (docker.status !== 0) {
  console.log("Docker is unreachable. Trying to start Docker Desktop…");
  run("docker", "desktop", "start", "--timeout", "90");
}
run("npm", "run", "db:up");
run("npm", "run", "db:setup");
