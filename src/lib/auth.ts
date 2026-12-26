import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { betterAuth } from "better-auth";
import { z } from "zod";
import { db } from "@/db";
import { accounts, sessions, users, verifications } from "@/db/schema";
import { APP_NAME } from "./brand";
import { AppError } from "./errors";
import { signupInput, withLocation } from "./profile";
import { clientIp, rateLimit } from "./rate-limit";

/** Sign-up, login and sessions for people. Assistants log in with the tokens in tokens.ts instead. */
export const auth = betterAuth({
  appName: APP_NAME,
  // Trust this deployment only. Custom domains use the configured public origin.
  baseURL: process.env.BETTER_AUTH_URL || { allowedHosts: process.env.VERCEL_URL ? [process.env.VERCEL_URL] : ["localhost:*", "127.0.0.1:*"] },
  // The public domain. BETTER_AUTH_URL may still name the older one, which redirects here.
  trustedOrigins: ["https://twiggymcp.vercel.app"],
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: { user: users, session: sessions, account: accounts, verification: verifications },
  }),
  // Requests from other websites are refused. Saying so here keeps that on in tests too.
  advanced: { database: { generateId: "uuid" }, disableOriginCheck: false },
  emailAndPassword: { enabled: true, maxPasswordLength: 72 },
  session: { expiresIn: 30 * 86_400 },
  user: {
    additionalFields: {
      diet: { type: "string", required: true },
      allergens: { type: "string[]", required: true },
      budget: { type: "number", required: false },
      city: { type: "string", required: true },
      address: { type: "string", required: true },
      lat: { type: "number", required: true },
      lng: { type: "number", required: true },
    },
  },
  // Profiles change only through /api/profile, which checks every field.
  disabledPaths: ["/update-user"],
  // The limits below are counted in Postgres. The built-in ones are per server, which means little on serverless.
  rateLimit: { enabled: false },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      try {
        const ip = ctx.headers ? clientIp(ctx.headers) : "server";
        if (ctx.path === "/sign-in/email") await rateLimit(`login:${ip}:${String(ctx.body?.email).toLowerCase()}`, 10, 600);
        if (ctx.path === "/sign-up/email") {
          await rateLimit(`signup:${ip}`, 20, 3600);
          // Replaces the body, so a caller can't choose their own coordinates or an unknown diet.
          return { context: { body: withLocation(signupInput.parse(ctx.body)) } };
        }
      } catch (error) {
        if (error instanceof z.ZodError) throw new APIError("BAD_REQUEST", { code: "INVALID_INPUT", message: error.issues[0].message });
        if (error instanceof AppError) throw new APIError("TOO_MANY_REQUESTS", { code: error.code, message: error.message });
        throw error;
      }
    }),
  },
});
