import { sql } from "drizzle-orm";
import { db } from "@/db";
import { dishes } from "@/db/schema";
import { AppError } from "./errors";

export function managedVoiceReady() {
  const e = process.env;
  return !!(e.SARVAM_VOICE_API_KEY && e.SARVAM_ORG_ID && e.SARVAM_WORKSPACE_ID &&
    e.SARVAM_APP_ID && (e.SARVAM_TOOL_SECRET?.length ?? 0) >= 32);
}

export function voiceServices() {
  const service = process.env.SARVAM_API_KEY ? "sarvam" : null;
  return { transcribe: service, speak: service, ...(managedVoiceReady() ? { managed: true } : {}),
    ...(process.env.ENABLE_DEEPGRAM === "true" && process.env.DEEPGRAM_API_KEY ? { deepgram: true } : {}) };
}

async function call(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!response?.ok) {
    console.error("Speech service failed:", response?.status ?? "network");
    throw new AppError("VOICE_FAILED", "The voice service isn't answering. Try again or type instead.", 502);
  }
  return response.json();
}

let dishNames: string[] | undefined;

/** Up to 50 dish names, which help the recogniser hear "chole bhature" and not "holy batter". */
async function menuWords(): Promise<string[]> {
  if (!dishNames) {
    const base = sql<string>`regexp_replace(${dishes.name}, ' \\(.*\\)$', '')`;
    dishNames = (await db.selectDistinct({ name: base }).from(dishes).limit(50)).map((d) => d.name);
  }
  return dishNames;
}

/** Audio in, text out. Hindi comes back in Devanagari with English words left in English. */
export async function transcribe(audio: File): Promise<string> {
  if (!voiceServices().transcribe) throw new AppError("NO_VOICE_KEY", "No speech service is set up.", 503);

  const form = new FormData();
  form.set("file", audio);
  form.set("model", "saaras:v4");
  form.set("mode", "codemix");
  form.set("language_code", "unknown");
  form.set("keyterms", JSON.stringify(await menuWords()));
  const result = await call("https://api.sarvam.ai/speech-to-text", {
    method: "POST", headers: { "api-subscription-key": process.env.SARVAM_API_KEY! }, body: form,
  });
  return String(result.transcript ?? "").trim();
}

/** Text in, MP3 out. */
export async function speak(text: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!voiceServices().speak) throw new AppError("NO_VOICE_KEY", "No speech service is set up.", 503);
  const hindi = /[\u0900-\u097F]/.test(text);
  const result = await call("https://api.sarvam.ai/text-to-speech", {
    method: "POST",
    headers: { "api-subscription-key": process.env.SARVAM_API_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({
      text,
      language_code: hindi ? "hi-IN" : "en-IN",
      model: "bulbul:v4-flash",
      speaker: hindi ? "ritu_hi_customer" : "simran_en_customer",
      output_audio_codec: "mp3",
    }),
  });
  const [audio] = (result.audios ?? []) as string[];
  if (!audio) throw new AppError("VOICE_FAILED", "The voice service sent no audio.", 502);
  return new Uint8Array(Buffer.from(audio, "base64"));
}
