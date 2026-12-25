import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { digest, withCall } from "@/agent/sarvam-call";
import { voiceTurn } from "@/agent/voice-agent";
import { loadMessages } from "@/agent/history";
import { AppError } from "@/lib/errors";
import { bearerToken, handle, readJson } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

const tool = z.object({
  call_id: z.string().uuid(),
  name: z.enum(["search_restaurants", "get_menu", "view_cart", "add_to_cart", "update_cart_item",
    "preview_order", "place_order", "track_order", "cancel_order", "get_past_orders", "add_allergen"]),
  input: z.record(z.string(), z.unknown()).default({}),
}).strict();

export const POST = handle(async request => {
  const secret = process.env.SARVAM_TOOL_SECRET;
  if (!secret || secret.length < 32 || !timingSafeEqual(Buffer.from(digest(secret)), Buffer.from(digest(bearerToken(request) ?? "")))) {
    throw new AppError("UNAUTHORIZED", "Invalid webhook credential.", 401);
  }
  const { call_id, name, input } = await readJson(request, tool);
  await rateLimit("indus:" + digest(call_id), 100, 300);
  return withCall(call_id, null, async (user, scope) => {
    const messages = await loadMessages(user, scope.store);
    const turn = messages.findLast(m => m.role === "user")?.id;
    if (!turn?.startsWith(scope.prefix)) return {error: "Wait for the browser transcript before using tools."};
    const id = digest(JSON.stringify([turn, name, Object.entries(input).sort(([a],[b]) => a.localeCompare(b))]));
    const result = await voiceTurn(user, {type: "tool", turn, id, name, input}, scope);
    try { return JSON.parse(result.content!); }
    catch { return {error: result.content}; }
  });
});
