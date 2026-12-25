import { sql } from "drizzle-orm";
import { db } from "@/db";
import { rateLimits } from "@/db/schema";
import { AppError } from "./errors";

export const clientIp = (headers: Headers) => headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";

/** Counts requests in Postgres, so the limit holds across serverless instances. */
export async function rateLimit(key: string, max: number, windowSeconds: number) {
  const resetAt = new Date(Date.now() + windowSeconds * 1000);
  const expired = sql`${rateLimits.resetAt} < now()`;
  const [row] = await db.insert(rateLimits).values({ key, count: 1, resetAt }).onConflictDoUpdate({
    target: rateLimits.key,
    set: {
      count: sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`,
      resetAt: sql`case when ${expired} then excluded.reset_at else ${rateLimits.resetAt} end`,
    },
  }).returning();
  if (row.count > max) throw new AppError("RATE_LIMITED", "Too many requests. Wait a few minutes and try again.", 429);
}
