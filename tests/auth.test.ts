import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { db } from "@/db";
import { accounts, users } from "@/db/schema";
import { auth } from "@/lib/auth";
import { issueToken, rotateToken, userFromToken } from "@/lib/tokens";

// A new address each run, because sign-ups are limited per address and the counts stay in the test database.
const ADDRESS = `test-${Date.now()}`;

/** Calls Better Auth the way a browser does, through its HTTP handler. */
async function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  const response = await auth.handler(new Request(`http://localhost:3000/api/auth${path}`, {
    method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "application/json", Origin: "http://localhost:3000", "x-forwarded-for": ADDRESS, ...headers },
  }));
  return { status: response.status, body: await response.json().catch(() => null), cookie: response.headers.get("set-cookie") ?? "" };
}
const newcomer = (changes: object = {}) => ({
  name: "Tara", email: `t${Date.now()}${Math.random()}@twiggy.test`, password: "correct horse", diet: "non-veg", allergens: ["Peanuts"], budget: null, city: "bangalore", address: "1 Road", ...changes,
});

test("sign up cleans the profile, logs in, and hides the password", async () => {
  const input = newcomer({ lat: 0, lng: 0 });
  const { status, body, cookie } = await post("/sign-up/email", input);
  expect(status).toBe(200);
  expect(cookie).toContain("HttpOnly");

  const [user] = await db.select().from(users).where(eq(users.id, body.user.id));
  expect(user).toMatchObject({ diet: "nonveg", allergens: ["peanut"], city: "Bengaluru" });
  expect(user.lat).toBeGreaterThan(12); // the made-up coordinates were ignored
  const [login] = await db.select().from(accounts).where(eq(accounts.userId, user.id));
  expect(login.password).not.toContain("correct horse");

  expect((await post("/sign-up/email", input)).status).toBe(422);
  expect((await post("/sign-in/email", { email: input.email, password: "correct horse" })).status).toBe(200);
  expect((await post("/sign-in/email", { email: input.email, password: "wrong horse" })).status).toBe(401);
  expect((await post("/sign-in/email", { email: "nobody@twiggy.test", password: "wrong horse" })).status).toBe(401);
});

test("sign up refuses bad details with a plain message", async () => {
  expect((await post("/sign-up/email", newcomer({ diet: "vegan" }))).status).toBe(400);
  expect((await post("/sign-up/email", newcomer({ password: "short" }))).body.message).toBe("Use at least 8 characters.");
});

test("nobody can change a profile, or guess a password, around our own checks", async () => {
  const input = newcomer();
  const { cookie } = await post("/sign-up/email", input);
  expect((await post("/update-user", { allergens: [] }, { cookie: cookie.split(";")[0] })).status).toBe(404);
  expect((await post("/sign-in/email", input, { Origin: "https://evil.example", cookie: cookie.split(";")[0] })).status).toBe(403);
  for (let i = 0; i < 10; i++) await post("/sign-in/email", { email: input.email, password: "wrong horse" });
  expect((await post("/sign-in/email", { email: input.email, password: "correct horse" })).status).toBe(429);
});

test("assistant tokens work until they are replaced", async () => {
  const { body } = await post("/sign-up/email", newcomer());
  const first = await issueToken(body.user.id);
  expect((await userFromToken(first))?.id).toBe(body.user.id);
  const second = await rotateToken(body.user.id);
  expect(await userFromToken(first)).toBeNull();
  expect((await userFromToken(second))?.id).toBe(body.user.id);
  expect(await userFromToken("twg_fake")).toBeNull();
});
