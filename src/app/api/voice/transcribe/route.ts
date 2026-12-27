import { AppError } from "@/lib/errors";
import { handle, requireUser } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { transcribe } from "@/lib/voice";

export const maxDuration = 30;
const MAX_BYTES = 4_000_000;

/** Speech to text. Takes a form with one recording in `file`. */
export const POST = handle(async (request) => {
  const user = await requireUser(request);
  await rateLimit(`voice-ip:${clientIp(request.headers)}`, 120, 600);
  await rateLimit(`listen:${user.id}`, 60, 600);
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size === 0) throw new AppError("NO_AUDIO", "Send a recording in the file field.");
  if (file.size > MAX_BYTES) throw new AppError("AUDIO_TOO_LONG", "Audio clips must be at most 4 MB.", 413);
  if (file.type && !file.type.startsWith("audio/") && file.type !== "video/webm") throw new AppError("NOT_AUDIO", "Send an audio recording, such as WAV, MP3 or WebM.", 415);
  return { text: await transcribe(file, form?.get("provider") === "deepgram" ? "deepgram" : "sarvam") };
});
