import { setTimeout as delay } from "node:timers/promises";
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

// The editor has no live call. This probe can only return a fixed response.
const setupProbe = z.object({
  name: z.preprocess(decodeField, z.literal("test_connection")),
  input: z.preprocess(decodeField, z.object({}).strict()).optional(),
  call_id: z.unknown().optional(),
}).strict();
const setupResult = {result: "Setup test only. No live cart was accessed."};

const tool = z.object({
  call_id: z.preprocess(decodeField, z.string().uuid()),
  name: z.preprocess(decodeField, z.enum(["search_restaurants", "get_menu", "view_cart", "add_to_cart", "update_cart_item",
    "preview_order", "place_order", "track_order", "cancel_order", "get_past_orders", "add_allergen"])),
  input: z.preprocess(decodeField, z.record(z.string(), z.unknown())).default({}),
}).strict();

// Indus maps this single text field into the agent prompt across all tool schemas.
function reply(data: Record<string, unknown>) {
  let result = JSON.stringify(data);
  if (Array.isArray(data.orders) && !data.orders.length) result = "Lookup succeeded. No past orders for this account. Tell the user their order history is empty.";
  if (Array.isArray(data.restaurants) && !Array.isArray(data.items)) {
    result = data.restaurants.length
      ? JSON.stringify({restaurants: data.restaurants})
      : "No matching restaurants. Do not suggest unavailable items. " + JSON.stringify(data.hidden_for_safety ?? {});
  }
  return {...data, result};
}

function searchInput(input: Record<string, unknown>) {
  if (typeof input.query !== "string") return input;
  const words = input.query.trim().split(/\s+/);
  const spicy = /^(?:spicy|स्पाइसी|तीखा|तीखी|तीखे)$/i;
  if (!words.some(w => spicy.test(w))) return input;
  return {...input, query: words.filter(w => !spicy.test(w)).join(" "), min_spice: input.min_spice ?? 3};
}

export const POST = handle(async request => {
  const secret = process.env.SARVAM_TOOL_SECRET;
  if (!secret || secret.length < 32 || !timingSafeEqual(Buffer.from(digest(secret)), Buffer.from(digest(bearerToken(request) ?? "")))) {
    throw new AppError("UNAUTHORIZED", "Invalid webhook credential.", 401);
  }
  const raw = await readJson(request, z.unknown());
  if (setupProbe.safeParse(raw).success) return setupResult;
  const parsed = tool.safeParse(raw);
  if (!parsed.success) {
    const fields = z.record(z.string(), z.unknown()).safeParse(raw).data ?? {};
    // Never log raw arguments, transcripts, identifiers or auth headers.
    console.warn("Indus invalid fields", parsed.error.issues.map(i => [i.path[0], i.code]),
      { callIdType: typeof fields.call_id, uuidLength: typeof fields.call_id === "string" && fields.call_id.length === 36,
        nameType: typeof fields.name, inputType: typeof fields.input });
    throw parsed.error;
  }
  const { call_id, name } = parsed.data;
  const input = name === "search_restaurants" ? searchInput(parsed.data.input) : parsed.data.input;
  // The authenticated dashboard can discover the response field without a real shopper.
  if (call_id === "00000000-0000-0000-0000-000000000000" && name === "view_cart") {
    return setupResult;
  }
  await rateLimit("indus:" + digest(call_id), 100, 300);
  const readOnly = ["search_restaurants", "get_menu", "get_past_orders", "view_cart", "track_order"].includes(name);
  let previewWait = 0;
  let pendingId: string | undefined;
  const attempt = () => withCall(call_id, null, async (user, scope) => {
    const messages = await loadMessages(user, scope.store);
    const previous = messages.findLast(m => m.role === "user");
    if (pendingId && previous?.id !== pendingId) throw new AppError("STALE_TURN", "Voice turn changed.", 409);
    let turn = previous?.id;
    // Indus may call the webhook before the transcript reaches our server. Only
    // reads can start a pending turn. The browser fills it under the same lock.
    if (!turn?.startsWith(scope.prefix) || (messages.at(-1)?.role === "assistant" &&
        messages.at(-1)?.parts.some(p => p.type === "text") && previous?.parts.length)) {
      if (!readOnly) {
        if (name === "place_order" && !turn?.startsWith(scope.prefix)) {
          return reply({error: "Wait for the browser transcript before using tools."});
        }
        return null;
      }
      turn = scope.prefix + generateId();
      await saveMessages(user, [...messages, {id: turn, role: "user", parts: []}], scope.store);
    } else if (!readOnly && !previous?.parts.length) {
      pendingId = turn;
      return null;
    }
    // Sarvam can issue a preview alongside the edit. Let the edit acquire the
    // call lock first, then take the actual snapshot once, even for an empty cart.
    if (name === "preview_order") {
      const last = messages.at(-1);
      const edited = last?.role === "assistant" && last.parts.some(p =>
        p.type === "dynamic-tool" && ["add_to_cart", "update_cart_item"].includes(p.toolName));
      if (!edited && previewWait++ < 2) {
        pendingId = turn;
        return null;
      }
    }
    const id = digest(JSON.stringify([turn, name, Object.entries(input).sort(([a],[b]) => a.localeCompare(b))]));
    const result = await voiceTurn(user, {type: "tool", turn, id, name, input}, scope);
    try { return reply(JSON.parse(result.content!)); }
    catch { return reply({error: result.content}); }
  });

  // Release the call lock between checks so the browser can save its transcript.
  // Retry only before execution, never an executed commerce action.
  for (const ms of [0, 80, 160, 320, 480, 640, 800, 800, 800, 400, 400]) {
    if (ms) await delay(ms);
    const response = await attempt();
    if (response !== null) return response;
  }
  return reply({error: "No new transcript received. No changes made. Ask the user to repeat."});
});
