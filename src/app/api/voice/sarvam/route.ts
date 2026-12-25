import { z } from "zod";
import { endCall, startCall, withCall } from "@/agent/sarvam-call";
import { voiceEvent, voiceTurn } from "@/agent/voice-agent";
import { loadMessages } from "@/agent/history";
import { handle, readJson, requireSession } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rate-limit";

const call = { callId: z.string().uuid() };
const events = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start") }),
  z.object({ ...call, type: z.literal("end") }),
  z.object({ ...call, type: z.literal("sync"), turn: z.string() }),
  ...voiceEvent.options.filter(o => ["user", "assistant"].includes(o.shape.type.value))
    .map(o => o.extend(call)),
]);

export const POST = handle(async request => {
  const user = await requireSession(request);
  const event = await readJson(request, events);
  await rateLimit(`agent-events:${user.id}`, 240, 600);
  if (event.type === "start") {
    await rateLimit(`agent-start:${user.id}`, 8, 600);
    await rateLimit(`agent-ip:${clientIp(request.headers)}`, 24, 600);
    return Response.json(await startCall(user), { headers: { "Cache-Control": "no-store" } });
  }
  if (event.type === "end") return endCall(event.callId, user);
  return withCall(event.callId, user.id, async (caller, scope) => {
    if (event.type === "sync") {
      const messages = await loadMessages(caller, scope.store);
      return {message: messages.at(-2)?.id === event.turn ? messages.at(-1) : undefined};
    }
    return voiceTurn(caller, event, scope);
  });
});
