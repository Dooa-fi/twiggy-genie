/**
 * The ways to talk to Genie, cheapest first. A chained pipeline is our own speech-to-text,
 * the same chat agent as typing, then text-to-speech. A managed agent is one vendor socket.
 *
 * Prices are pay-as-you-go list prices from Dec 2026, before GST:
 *   Sarvam: STT ₹0.49/min, Bulbul v4 Flash ₹2 per 1K chars, Voice Agents ₹3.50/min.
 *   Deepgram: Nova-3 pre-recorded $0.0043/min, Aura-1 $0.015 per 1K chars,
 *   Voice Agent API standard $0.075/min.
 * Aura-1 over Aura-2: our player waits for the whole clip, and Aura-1 finishes in about
 * 1.3 s against 2.9 s for Aura-2. Nova-3 Hindi transcribes Hinglish like Saaras does.
 * A typical minute of ordering, from our eval transcripts: the user speaks about 35 seconds
 * (sent as clips, so silence is free), Genie says about 360 characters, and the chat agent
 * uses about ₹0.08 of sarvam-105b tokens.
 */
export type SpeechProvider = "sarvam" | "deepgram";
export type PipelineId = "chain-deepgram" | "chain-mixed" | "chain-sarvam" | "agent-sarvam" | "agent-deepgram";

const USD_TO_INR = 88;
const SPOKEN_MINUTES = 35 / 60;
const REPLY_CHARACTERS = 360;
const LLM_PER_MINUTE = 0.08;
const STT_PER_MINUTE: Record<SpeechProvider, number> = { sarvam: 0.49, deepgram: 0.0043 * USD_TO_INR };
const TTS_PER_1K_CHARS: Record<SpeechProvider, number> = { sarvam: 2, deepgram: 0.015 * USD_TO_INR };

const chain = (stt: SpeechProvider, tts: SpeechProvider) =>
  SPOKEN_MINUTES * STT_PER_MINUTE[stt] + (REPLY_CHARACTERS / 1000) * TTS_PER_1K_CHARS[tts] + LLM_PER_MINUTE;

export type Pipeline = {
  id: PipelineId;
  label: string;
  parts: string;
  /** Estimated rupees per minute of conversation. */
  perMinute: number;
  speech?: { stt: SpeechProvider; tts: SpeechProvider };
};

export const PIPELINES: Pipeline[] = [
  { id: "chain-deepgram", label: "Cheapest", parts: "Deepgram Nova-3 → Sarvam 105B → Deepgram Aura (Hindi replies use Bulbul)", perMinute: chain("deepgram", "deepgram"), speech: { stt: "deepgram", tts: "deepgram" } },
  { id: "chain-mixed", label: "Fast, Indian voice", parts: "Deepgram Nova-3 → Sarvam 105B → Sarvam Bulbul", perMinute: chain("deepgram", "sarvam"), speech: { stt: "deepgram", tts: "sarvam" } },
  { id: "chain-sarvam", label: "All Sarvam", parts: "Sarvam Saaras → Sarvam 105B → Sarvam Bulbul", perMinute: chain("sarvam", "sarvam"), speech: { stt: "sarvam", tts: "sarvam" } },
  { id: "agent-sarvam", label: "Sarvam Voice Agent", parts: "Managed by Sarvam, one socket", perMinute: 3.5 },
  { id: "agent-deepgram", label: "Deepgram Voice Agent", parts: "Managed by Deepgram, one socket", perMinute: 0.075 * USD_TO_INR },
];

export type VoiceServices = { managed?: boolean; deepgram?: boolean; deepgramSpeech?: boolean; transcribe: string | null; speak: string | null };

/** The pipelines this deployment has keys for. */
export function availablePipelines(services: VoiceServices) {
  const sarvam = !!services.transcribe;
  return PIPELINES.filter(({ id }) => ({
    "chain-mixed": sarvam && !!services.deepgramSpeech,
    "chain-sarvam": sarvam,
    "chain-deepgram": sarvam && !!services.deepgramSpeech,
    "agent-sarvam": !!services.managed,
    "agent-deepgram": !!services.deepgram,
  })[id]);
}

export const rupeesPerMinute = (value: number) => `₹${value.toFixed(2)}/min`;
