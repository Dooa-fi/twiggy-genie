import type { SpeechProvider } from "@/lib/voice-pipelines";

/** The chosen pipeline's speech services. Set by useVoice before each conversation. */
export const providers: { stt: SpeechProvider; tts: SpeechProvider } = { stt: "sarvam", tts: "sarvam" };

const MIC_BLOCKED = "Allow microphone access in your browser to talk to your agent.";
const DID_NOT_HEAR = "Couldn't hear that. Try again or type instead.";

/** Reports the volume of a sound source from 0 to 1, many times a second, until stopped. */
function watchVolume(context: AudioContext, source: AudioNode, onVolume: (volume: number) => void): () => void {
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const loudness = Math.sqrt(samples.reduce((sum, s) => sum + s * s, 0) / samples.length);
    onVolume(Math.min(1, loudness * 5));
  }, 40);
  return () => { clearInterval(timer); source.disconnect?.(analyser); analyser.disconnect(); };
}

// Only Talk uses endpoint detection. Dictation always waits for a button.
export function turnDetector(start: number) {
  let voiced = 0, lastVoice = start;
  return (level: number, now: number, playing = false) => {
    if (level > (playing && voiced < 3 ? .10 : .048)) {
      if (now - lastVoice > 240 && voiced < 3) voiced = 0;
      voiced++;
      if (voiced === 3) { lastVoice = now; return "start"; }
      lastVoice = now;
    }
    if (voiced >= 3 && now - lastVoice === 360) return "prepare";
    if (voiced >= 3 && now - lastVoice >= 840) return "submit";
    if (playing) start = now;
    if (voiced < 3 && now - start >= 18000) return "idle";
    return "listen";
  };
}

type ListenOptions = {
  onVolume: (volume: number) => void;
  onReady?: () => void;
  onRecorded: () => void;
  signal: AbortSignal;
  finish: AbortSignal;
};

export async function listen(options: ListenOptions): Promise<string> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    .catch(() => { throw new Error(MIC_BLOCKED); });
  let context: AudioContext | undefined;
  let file: File | null;
  const started = performance.now();
  try {
    if (options.signal.aborted || options.finish.aborted) return "";
    context = new AudioContext();
    file = await record(stream, context, options);
  } finally {
    // Release the microphone before uploading the clip, including on cancellation.
    stream.getTracks().forEach((track) => track.stop());
    void context?.close();
  }
  if (!file || options.signal.aborted) return "";
  options.onRecorded();
  if (performance.now() - started < 28_000 && file.size <= 4_000_000) return transcribeClip(file, options.signal);
  return transcribeLongRecording(file, options.signal);
}

async function record(stream: MediaStream, context: AudioContext, { onVolume, signal, finish, onReady }: ListenOptions) {
  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  const finished = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = () => reject(new Error(DID_NOT_HEAR));
  });
  recorder.ondataavailable = (event) => chunks.push(event.data);
  const stop = () => { if (recorder.state !== "inactive") recorder.stop(); };
  // A dictation that never rose above room noise isn't uploaded. Speech models can hear words in silence.
  let loudest = 0;
  const stopWatching = watchVolume(context, context.createMediaStreamSource(stream), (volume) => { loudest = Math.max(loudest, volume); onVolume(volume); });
  signal.addEventListener("abort", stop);
  finish.addEventListener("abort", stop);
  try {
    recorder.start();
    onReady?.();
    await finished;
  } finally {
    stopWatching();
    onVolume(0);
    signal.removeEventListener("abort", stop);
    finish.removeEventListener("abort", stop);
  }
  if (signal.aborted) return null;
  if (!finish.aborted || !chunks.some((chunk) => chunk.size) || loudest < 0.05) throw new Error(DID_NOT_HEAR);
  const type = (recorder.mimeType || chunks[0]?.type || "audio/webm").split(";")[0];
  return new File(chunks, `speech.${type.split("/")[1]}`, { type });
}

// Sarvam REST accepts less than 30 seconds. Only after Stop or Send, split long
// recordings near quiet boundaries and combine the transcripts into one turn.
export async function transcribeLongRecording(file: File, signal: AbortSignal) {
  const rate = 16000;
  const decoder = new OfflineAudioContext(1, 1, rate);
  const audio = await decoder.decodeAudioData(await file.arrayBuffer());
  const samples = audio.getChannelData(0);
  const words: string[] = [];
  for (let start = 0; start < samples.length;) {
    signal.throwIfAborted();
    let end = samples.length;
    if (end - start > 28 * rate) {
      let quietest = Infinity;
      for (let i = start + 28 * rate; i >= start + 24 * rate; i -= 320) {
        let energy = 0;
        for (let j = i - 320; j < i; j++) energy += samples[j] ** 2;
        if (energy < quietest) { quietest = energy; end = i; }
      }
    }
    const clip = samples.subarray(start, end);
    if (clip.some((value) => Math.abs(value) > 0.001)) {
      const text = await transcribeClip(wavFile(clip, rate), signal, true);
      if (text) words.push(text);
    }
    start = end;
  }
  if (!words.length) throw new Error(DID_NOT_HEAR);
  return words.join(" ");
}

export function wavFile(samples: Float32Array, rate: number) {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const label = (offset: number, text: string) => new Uint8Array(bytes, offset, text.length).set(new TextEncoder().encode(text));
  label(0, "RIFF");
  view.setUint32(4, bytes.byteLength - 8, true);
  label(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  label(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((value, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, value)) * 32767, true));
  return new File([bytes], "speech.wav", { type: "audio/wav" });
}

export async function transcribeClip(file: File, signal: AbortSignal, allowSilence = false): Promise<string> {
  const form = new FormData();
  form.set("file", file);
  form.set("provider", providers.stt);
  const response = await fetch("/api/voice/transcribe", { method: "POST", body: form, signal });
  const result = await response.json().catch(() => null);
  if (!response.ok || typeof result?.text !== "string" || (!allowSilence && !result.text.trim())) throw new Error(result?.error?.message ?? DID_NOT_HEAR);
  return result.text;
}

export async function synthesize(text: string, signal: AbortSignal) {
  const response = await fetch("/api/voice/speak", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, provider: providers.tts }), signal,
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error?.message ?? "Voice reply unavailable.");
  }
  return response.arrayBuffer();
}

/** Splits a reply into whole sentences for speech requests. The first plays alone so audio starts sooner. */
export function sentences(text: string, max = 240): string[] {
  const chunks: string[] = [];
  for (const sentence of text.split(/(?<=[.!?।])\s+/u)) {
    const last = chunks.at(-1);
    if (last && chunks.length > 1 && last.length + sentence.length < max) chunks[chunks.length - 1] = `${last} ${sentence}`;
    else for (let i = 0; i < sentence.length; i += max) chunks.push(sentence.slice(i, i + max));
  }
  return chunks.map((c) => c.trim()).filter(Boolean);
}

/** Unlock one playback context on tap so later replies can play on mobile. */
export class Speaker {
  readonly context: AudioContext;
  private last: Promise<void> = Promise.resolve();
  private controller = new AbortController();
  private current?: AudioBufferSourceNode;
  get playing() { return !!this.current; }

  constructor(private onVolume: (volume: number) => void, private onError: (message: string) => void, sampleRate?: number) {
    this.context = new AudioContext({ sampleRate });
    void this.context.resume().catch(() => onError("Enable sound to hear replies."));
  }

  say(text: string) {
    const line = text.replace(/[*_#`]/g, "").replace(/₹\s?([\d,]+)/g, (_, amount) => `${amount.replaceAll(",", "")} rupees`);
    // Sentence by sentence: the first one plays sooner, and long replies are never cut short.
    for (const sentence of sentences(line)) this.queue(sentence);
    return this.last;
  }

  private queue(line: string) {
    const { signal } = this.controller;
    // Fetch the next sentence during playback but keep the audio in order.
    if (signal.aborted || !line.trim()) return;
    const audio = synthesize(line, signal).catch(() => null);
    this.last = this.last.then(async () => {
      if (signal.aborted) return;
      try {
        const data = await audio;
        if (signal.aborted) return;
        if (!data) throw new Error("Speech unavailable");
        await this.play(data, signal);
      } catch {
        if (!signal.aborted) this.onError("Couldn’t play the voice reply. Read it in chat.");
      }
    });
  }

  async play(data: ArrayBuffer, signal: AbortSignal) {
    const buffer = await this.context.decodeAudioData(data);
    if (signal.aborted) return;
    if (this.context.state !== "running") throw new Error("Enable sound to hear replies.");
    const source = this.context.createBufferSource();
    this.current = source;
    source.buffer = buffer;
    source.connect(this.context.destination);
    const unwatch = watchVolume(this.context, source, this.onVolume);
    try {
      await new Promise<void>((resolve) => {
        source.onended = () => resolve();
        source.start();
      });
    } finally {
      unwatch();
      source.disconnect();
      this.current = undefined;
      this.onVolume(0);
    }
  }

  hush() {
    this.controller.abort();
    this.controller = new AbortController();
    this.current?.stop();
    this.onVolume(0);
  }

  close() {
    this.hush();
    void this.context.close();
  }
}
