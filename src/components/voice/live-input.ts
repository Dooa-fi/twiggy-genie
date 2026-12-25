import { transcribeClip, transcribeLongRecording, turnDetector, wavFile } from "./speech";

type Events = {
  signal: AbortSignal;
  playing: () => boolean;
  onReady: () => void;
  onStart: () => void;
  onLevel: (level: number) => void;
  onCaption: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (error: unknown) => void;
  onIdle: () => void;
};

const loaded = new WeakMap<AudioContext, Promise<void>>();

function clip(frames: Float32Array[], rate: number) {
  const samples = new Float32Array(frames.length * frames[0].length);
  frames.forEach((frame, index) => samples.set(frame, index * frame.length));
  return wavFile(samples, rate);
}

// A short rolling buffer preserves the first syllable of an interruption.
// Preview requests are display-only. Only a complete utterance reaches chat.
export function captureFrames(rate: number, events: Events) {
  const { signal } = events;
  let detect = turnDetector(0);
  let elapsed = 0;
  let frames: Float32Array[] = [];
  let talking = false;
  let preview: AbortController | undefined;
  let early: { cancel: AbortController; result: Promise<string | undefined> } | undefined;
  let triedEarly = false;
  let generation = 0;
  let nextCaption = 0;
  let preceding = "";
  let finals = Promise.resolve();

  signal.addEventListener("abort", () => preview?.abort(), { once: true });
  return (frame: Float32Array) => {
    if (signal.aborted) return;
    elapsed += 40;
    const level = Math.min(1, 5 * Math.sqrt(frame.reduce((sum, v) => sum + v * v, 0) / frame.length));
    events.onLevel(level);
    const action = detect(level, elapsed, events.playing());
    if (action === "idle") return events.onIdle();
    frames.push(frame);
    if (!talking && frames.length > 8) frames.shift();
    if (action === "start") {
      generation++;
      nextCaption = 0;
      triedEarly = false;
      talking = true;
      events.onStart();
    }
    if (!talking) return;
    // Bound paid caption requests even during a long monologue.
    if (frames.length >= [30, 77, 150][nextCaption] && level > .025 && !preview) {
      nextCaption++;
      const request = new AbortController();
      preview = request;
      void transcribeClip(clip(frames, rate), request.signal, true).then(text => {
        if (!request.signal.aborted && text) events.onCaption(text);
      }).catch(() => {}).finally(() => { if (preview === request) preview = undefined; });
    }
    // Start the same upload 480 ms early, but keep listening for corrections.
    // At most one speculative request per turn, even with many mid-sentence pauses.
    if (early && level > .025) {
      early.cancel.abort();
      early = undefined;
    }
    if (action === "prepare" && !triedEarly && frames.length < 688) {
      triedEarly = true;
      preview?.abort();
      const cancel = new AbortController();
      const file = clip(frames, rate);
      if (file.size <= 4_000_000) {
        const result = transcribeClip(file, AbortSignal.any([signal, cancel.signal]), true).catch(() => undefined);
        early = { cancel, result };
      }
    }
    if (action !== "submit") return;
    preview?.abort();
    preview = undefined;
    const id = generation;
    const prepared = early?.result;
    early = undefined;
    const file = clip(frames.slice(0, -12), rate);
    const long = frames.length >= 700 || file.size > 4_000_000;
    frames = [];
    talking = false;
    detect = turnDetector(elapsed);
    finals = finals.then(async () => {
      if (signal.aborted) return;
      const ready = await prepared;
      if (signal.aborted) return;
      const text = ready ?? await (long ? transcribeLongRecording(file, signal) : transcribeClip(file, signal, true));
      if (signal.aborted) return;
      // Speech resumed before the previous request completed. Preserve both phrases.
      if (id !== generation) preceding += text + " ";
      else {
        events.onFinal(preceding + text);
        preceding = "";
      }
    }).catch(error => { if (!signal.aborted) events.onError(error); });
  };
}

export async function liveInput(context: AudioContext, events: Events) {
  const capture = captureFrames(context.sampleRate, events);
  return microphone(context, events.signal, capture, events.onError, events.onReady);
}

export async function microphone(context: AudioContext, signal: AbortSignal, capture: (frame: Float32Array) => void,
  onError: (error: Error) => void, onReady: () => void, sample?: AudioBuffer) {
  if (!loaded.has(context)) loaded.set(context, context.audioWorklet.addModule("/voice-input.js"));
  await loaded.get(context);
  if (signal.aborted) return;
  let source: AudioNode;
  if (sample) {
    // A silent tail keeps the same worklet feeding frames until end-of-turn.
    const buffer = context.createBuffer(1, sample.length + 5 * context.sampleRate, context.sampleRate);
    buffer.copyToChannel(sample.getChannelData(0), 0);
    const clip = context.createBufferSource();
    clip.buffer = buffer;
    clip.connect(context.destination);
    source = clip;
    clip.start();
    signal.addEventListener("abort", () => clip.stop(), { once: true });
  } else {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    const release = () => stream.getTracks().forEach(track => track.stop());
    if (signal.aborted) return release();
    signal.addEventListener("abort", release, { once: true });
    source = context.createMediaStreamSource(stream);
  }
  const node = new AudioWorkletNode(context, "voice-input", { numberOfOutputs: 0 });
  signal.addEventListener("abort", () => {
    node.port.close();
    source.disconnect();
    node.disconnect();
  }, { once: true });
  node.onprocessorerror = () => onError(new Error("Mic interrupted. Tap Resume to reconnect."));
  node.port.onmessage = ({ data }) => capture(data);
  source.connect(node);
  onReady();
}
