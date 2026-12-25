import { generateId } from "ai";
import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { digest, withCall } from "@/agent/sarvam-call";
import { voiceTurn } from "@/agent/voice-agent";
import { loadMessages, saveMessages } from "@/agent/history";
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
  return withCall(call_id, null, async (user, scope) => {
    const messages = await loadMessages(user, scope.store);
    const previous = messages.findLast(m => m.role === "user");
    const readOnly = ["search_restaurants", "get_menu", "get_past_orders", "view_cart", "track_order"].includes(name);
    let turn = previous?.id;
    // Indus may call the webhook before the transcript reaches our server. Only
    // reads can start a pending turn. The browser fills it under the same lock.
    if (!turn?.startsWith(scope.prefix) || (readOnly && messages.at(-1)?.role === "assistant" &&
        messages.at(-1)?.parts.some(p => p.type === "text") && previous?.parts.length)) {
      if (!readOnly) return {error: "Wait for the browser transcript before using tools."};
      turn = scope.prefix + generateId();
      await saveMessages(user, [...messages, {id: turn, role: "user", parts: []}], scope.store);
    } else if (!readOnly && !previous?.parts.length) {
      return {error: "Wait for the browser transcript before using tools."};
    }
    const id = digest(JSON.stringify([turn, name, Object.entries(input).sort(([a],[b]) => a.localeCompare(b))]));
    const result = await voiceTurn(user, {type: "tool", turn, id, name, input}, scope);
    try { return JSON.parse(result.content!) as unknown; }
    catch { return {error: result.content}; }
  });
});
