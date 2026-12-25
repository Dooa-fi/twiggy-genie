import { setTimeout as delay } from "node:timers/promises";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { digest, withCall } from "@/agent/sarvam-call";
import { voiceTurn } from "@/agent/voice-agent";
import { loadMessages } from "@/agent/history";
import { AppError } from "@/lib/errors";
import { bearerToken, handle, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

// Indus can send a JSON body field as text. Decode it once and validate the result.
function decodeField(value: unknown) {
  if (typeof value !== "string") return value;
  const text = value.trim();
  try { return JSON.parse(text); } catch { return text; }
}

const tool = z.object({
  call_id: z.preprocess(decodeField, z.string().uuid()),
  name: z.preprocess(decodeField, z.enum(["search_restaurants", "get_menu", "view_cart", "add_to_cart", "update_cart_item",
    "preview_order", "place_order", "track_order", "cancel_order", "get_past_orders", "add_allergen"])),
  input: z.preprocess(decodeField, z.record(z.string(), z.unknown())).default({}),
}).strict();

export const POST = handle(async request => {
  const secret = process.env.SARVAM_TOOL_SECRET;
  if (!secret || secret.length < 32 || !timingSafeEqual(Buffer.from(digest(secret)), Buffer.from(digest(bearerToken(request) ?? "")))) {
    throw new AppError("UNAUTHORIZED", "Invalid webhook credential.", 401);
  }
  const raw = await readJson(request, z.unknown());
  const parsed = tool.safeParse(raw);
  if (!parsed.success) {
    const fields = z.record(z.string(), z.unknown()).safeParse(raw).data ?? {};
    // Never log raw arguments, transcripts, identifiers or auth headers.
    console.warn("Indus invalid fields", parsed.error.issues.map(i => [i.path[0], i.code]),
      { callIdType: typeof fields.call_id, uuidLength: typeof fields.call_id === "string" && fields.call_id.length === 36,
        nameType: typeof fields.name, inputType: typeof fields.input });
    throw parsed.error;
  }
  const { call_id, name, input } = parsed.data;
  await rateLimit("indus:" + digest(call_id), 100, 300);
  // The browser posts the first transcript separately. Release the row lock between
  // attempts so that a faster webhook cannot block that transcript from arriving.
  const run = () => withCall(call_id, null, async (user, scope) => {
    const messages = await loadMessages(user, scope.store);
    const turn = messages.findLast(m => m.role === "user")?.id;
    if (!turn?.startsWith(scope.prefix)) return undefined;
    const id = digest(JSON.stringify([turn, name, Object.entries(input).sort(([a],[b]) => a.localeCompare(b))]));
    const result = await voiceTurn(user, {type: "tool", turn, id, name, input}, scope);
    try { return JSON.parse(result.content!) as unknown; }
    catch { return {error: result.content}; }
  });
  const result = await run();
  if (result !== undefined) return result;
  if (["search_restaurants", "get_menu", "get_past_orders", "view_cart", "track_order"].includes(name)) {
    for (const ms of [100, 200, 400, 700, 1000]) {
      await delay(ms);
      const retry = await run();
      if (retry !== undefined) return retry;
    }
  }
  return {error: "Wait for the browser transcript before using tools."};
});
