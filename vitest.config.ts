import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgres://twiggy:twiggy@127.0.0.1:5433/twiggy_test";

export default defineConfig(({ mode }) => ({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    // Integration tests always seed a separate database.
    env: { DATABASE_URL: TEST_DATABASE_URL },
    globalSetup: mode === "unit" ? [] : ["./tests/setup.ts"],
    include: mode === "unit" ? ["tests/{guardrails,consent,voice,sarvam,api-routes,transport,eval}.test.ts"] : ["tests/**/*.test.ts"],
  },
}));
