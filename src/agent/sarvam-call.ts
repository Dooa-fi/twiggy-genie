import { createHash, randomUUID } from "node:crypto";
import { and, eq, gt, like, lte } from "drizzle-orm";
import { db, type Db } from "@/db";
import { tokens, users, type User } from "@/db/schema";
import { AppError } from "@/lib/errors";
import { managedVoiceReady } from "@/lib/voice";

export const digest = (s: string) => createHash("sha256").update(s).digest("hex");
// A call identifier can never be exchanged for a normal MCP bearer token.
const tokenHash = (id: string) => "call:" + digest(id);

export async function startCall(user: User) {
  if (!managedVoiceReady()) throw new AppError("DISABLED", "Configure Sarvam Voice Agents first.", 503);
  const env = process.env;
  const [org, workspace, app] = [env.SARVAM_ORG_ID!, env.SARVAM_WORKSPACE_ID!, env.SARVAM_APP_ID!].map(encodeURIComponent);
  // Follow the signed URL flow in @sarvam/voice-agents-sdk 0.0.42. Never log the URL.
  const endpoint = `https://apps.sarvam.ai/api/app-runtime/orgs/${org}/workspaces/${workspace}/apps/${app}/url?interaction_type=call`;
  const response = await fetch(endpoint, {
    headers: { "X-API-Key": env.SARVAM_VOICE_API_KEY! }, cache: "no-store",
    redirect: "error", signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (response?.status === 404) {
    throw new AppError("VOICE_APP", "Sarvam couldn't find a voice agent. Check the workspace and agent ID, then commit a voice version in Indus.", 502);
  }
  if (response?.status === 401 || response?.status === 403) {
    throw new AppError("VOICE_AUTH", "Check the Voice Agents API key and workspace permissions in Indus.", 502);
  }
  const data = response?.ok && await response.json().catch(() => null);
  if (!data?.reference_id || typeof data.url !== "string" || !data.url.startsWith("wss://")) {
    throw new AppError("VOICE_START", "Sarvam couldn't open the call. Check the Voice Agents key and app ID.", 502);
  }
  const callId = randomUUID();
  await db.delete(tokens).where(and(like(tokens.tokenHash, "call:%"), lte(tokens.expiresAt, new Date())));
  await db.insert(tokens).values({ tokenHash: tokenHash(callId), userId: user.id, expiresAt: new Date(Date.now() + 310000) });
  const query = new URLSearchParams({user_identifier: callId, user_identifier_type: "custom",
    input_sample_rate: "16000", output_sample_rate: "16000", interaction_type: "call"});
  return { callId, url: data.url + (data.url.includes("?") ? "&" : "?") + query };
}

// Serialize the browser transcript and Indus webhook against the same call row.
export function withCall<T>(callId: string, owner: string | null,
  work: (user: User, scope: {store: Db; prefix: string}) => Promise<T>) {
  const hash = tokenHash(callId);
  return db.transaction(async store => {
    const [row] = await store.select({user: users}).from(tokens).innerJoin(users, eq(tokens.userId, users.id))
      .where(and(eq(tokens.tokenHash, hash), gt(tokens.expiresAt, new Date())))
      .for("update", {of: tokens});
    if (!row || (owner && owner !== row.user.id)) throw new AppError("CALL_EXPIRED", "Start a new voice call.", 403);
    return work(row.user, {store, prefix: hash + "."});
  });
}

/** Ends only the caller's own call. Another user's call id ends nothing and says so. */
export async function endCall(callId: string, user: User) {
  const ended = await db.delete(tokens).where(and(eq(tokens.tokenHash, tokenHash(callId)), eq(tokens.userId, user.id))).returning();
  return { ended: ended.length > 0 };
}
