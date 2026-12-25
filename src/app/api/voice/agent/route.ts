import { voiceSettings, voiceEvent, voiceTurn } from "@/agent/voice-agent";
import { AppError } from "@/lib/errors";
import { handle, readJson, requireSession } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const POST = handle(async request => {
  const user = await requireSession(request);
  const key = process.env.DEEPGRAM_API_KEY;
  if (!key || process.env.ENABLE_DEEPGRAM !== "true") throw new AppError("DISABLED", "Deepgram is not configured.", 503);
  const event = await readJson(request, voiceEvent);
  await rateLimit(`agent-events:${user.id}`, 240, 600);
  if (event.type !== "start") return voiceTurn(user, event);

  await rateLimit(`agent-start:${user.id}`, 8, 600);
  await rateLimit(`agent-ip:${clientIp(request.headers)}`, 24, 600);
  const [settings, grant] = await Promise.all([voiceSettings(user), fetch("https://api.deepgram.com/v1/auth/grant", {
    method: "POST", headers: { Authorization: `Token ${key}` }, signal: AbortSignal.timeout(15000),
    cache: "no-store",
  })]);
  if (grant.status === 403) throw new AppError("VOICE_AUTH", "Deepgram needs a Member key for browser calls. Select Sarvam to continue.", 502);
  if (!grant.ok) throw new AppError("VOICE_AUTH", "Deepgram could not start. Check key permissions or try Sarvam.", 502);
  const { access_token: token } = await grant.json();
  if (!token) throw new AppError("VOICE_AUTH", "Deepgram did not issue a session token.", 502);
  return Response.json({ token, settings }, { headers: { "Cache-Control": "no-store" } });
});
