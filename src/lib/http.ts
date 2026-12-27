import { headers } from "next/headers";
import { z } from "zod";
import type { User } from "@/db/schema";
import { auth } from "./auth";
import { AppError } from "./errors";
import { findUser } from "./profile";
import { userFromToken } from "./tokens";

/** Wraps a route handler: returns JSON, and turns expected errors into clean responses. */
export function handle<Context>(handler: (request: Request, context: Context) => Promise<unknown>) {
  return async (request: Request, context: Context): Promise<Response> => {
    try {
      const result = await handler(request, context);
      return result instanceof Response ? result : Response.json(result);
    } catch (error) {
      return errorResponse(error);
    }
  };
}

export function errorResponse(error: unknown): Response {
  if (error instanceof AppError) {
    return Response.json({ error: { code: error.code, message: error.message, ...error.details } }, { status: error.status });
  }
  if (error instanceof z.ZodError) {
    const [issue] = error.issues;
    const field = issue.path.join(".");
    return Response.json({ error: { code: "INVALID_INPUT", message: issue.message, field } }, { status: 400 });
  }
  console.error("Request failed", error instanceof Error ? error.name : "Unknown error");
  return Response.json({ error: { code: "SERVER_ERROR", message: "Something went wrong on our side. Try again." } }, { status: 500 });
}

export async function readJson<T extends z.ZodType>(request: Request, schema: T): Promise<z.output<T>> {
  const body = await request.json().catch(() => {
    throw new AppError("INVALID_JSON", "The request body must be JSON.");
  });
  return schema.parse(body);
}

export function bearerToken(request: Request): string | null {
  return request.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
}

/** The logged-in user, from an assistant's bearer token or a person's login cookie. */
export async function getUser(request?: Request): Promise<User | null> {
  const token = request && bearerToken(request);
  if (token) return userFromToken(token);
  // A login cookie only counts for changes made from this site.
  const origin = request?.headers.get("origin");
  if (origin && !["GET", "HEAD"].includes(request!.method) && URL.parse(origin)?.host !== request!.headers.get("host")) {
    throw new AppError("INVALID_ORIGIN", "Requests from other websites are refused.", 403);
  }
  const session = await auth.api.getSession({ headers: await headers() });
  return session && findUser(session.user.id);
}

export async function requireUser(request: Request): Promise<User> {
  const user = await getUser(request);
  if (!user) throw new AppError("UNAUTHORIZED", "Log in to continue.", 401);
  return user;
}

/** A bearer token grants shopping access. Only a browser session can change the safety profile or issue credentials. */
export async function requireSession(request: Request) {
  if (request.headers.has("authorization")) throw new AppError("SESSION_REQUIRED", "Use the signed-in website.", 403);
  return requireUser(request);
}
