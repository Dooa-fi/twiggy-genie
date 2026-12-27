import { z } from "zod";
import { handle, readJson, requireUser } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { speak } from "@/lib/voice";

export const maxDuration = 30;

/** Text to speech. The length limit keeps the cost of one reply small. */
export const POST = handle(async (request) => {
  const user = await requireUser(request);
  await rateLimit(`voice-ip:${clientIp(request.headers)}`, 120, 600);
  await rateLimit(`speak:${user.id}`, 120, 600);
  const { text, provider } = await readJson(request, z.object({ text: z.string().trim().min(1).max(600), provider: z.enum(["sarvam", "deepgram"]).default("sarvam") }));
  return new Response(await speak(text, provider), { headers: { "Content-Type": "audio/mpeg" } });
});
