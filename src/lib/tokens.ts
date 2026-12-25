import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { tokens, users, type User } from "@/db/schema";

const DAYS = 30;
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** Creates a bearer token for an assistant. Only its hash is stored, so a database leak exposes no usable tokens. */
export async function issueToken(userId: string): Promise<string> {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  await db.insert(tokens).values({ tokenHash: sha256(token), userId, expiresAt: new Date(Date.now() + DAYS * 86_400_000) });
  return token;
}

export async function userFromToken(token: string): Promise<User | null> {
  const [row] = await db.select({ user: users }).from(tokens)
    .innerJoin(users, eq(tokens.userId, users.id))
    .where(and(eq(tokens.tokenHash, sha256(token)), gt(tokens.expiresAt, new Date())));
  return row?.user ?? null;
}

/** Replaces the user's token, so an old one stops working when a new one is made. */
export async function rotateToken(userId: string): Promise<string> {
  await db.delete(tokens).where(eq(tokens.userId, userId));
  return issueToken(userId);
}
