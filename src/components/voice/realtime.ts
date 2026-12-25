import type { AgentMessage } from "@/agent/types";
import { api } from "@/lib/client";
import { microphone } from "./live-input";

type Events = {
  managed?: boolean;
  signal: AbortSignal;
  sample?: { audio: AudioBuffer; finish: () => void };
  onState: (state: "listening" | "speaking" | "thinking") => void;
  onHeard: (text: string) => void;
  onCaption: (text: string) => void;
  onMessage: (message: AgentMessage) => void;
  onLevel: (level: number) => void;
  onError: (error: Error) => void;
};

type Result = { message?: AgentMessage; content?: string };


export function pcm16(frame: Float32Array) {
  return Int16Array.from(frame, s => Math.round(Math.min(1, Math.max(-1, s)) * 32767));
}

export async function realtimeCall(context: AudioContext, events: Events) {
  const { signal, onError, sample, managed } = events;
  const path = managed ? "/api/voice/sarvam" : "/api/voice/agent";
  const provider = managed ? "Sarvam" : "Deepgram";
  const packet = (type: string, fields = {}) => ({type, origin: "client", timestamp: Date.now()/1000, ...fields});
  function sendFrame(pcm: Int16Array) {
    if (!managed) return socket.send(pcm);
    send(packet("client.media.audio_chunk", {
      audio_base64: btoa(String.fromCharCode(...new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength))),
      format: "audio/wav", sample_rate: 16000,
    }));
  }
  let ready = false;
  const pending: Int16Array[] = [];
  function streamFrame(frame: Float32Array) {
    if (signal.aborted) return;
    if (!playing.size) events.onLevel(Math.min(1, 5 * Math.sqrt(frame.reduce((sum, n) => sum + n*n, 0) / frame.length)));
    const pcm = pcm16(frame);
    if (!ready) {
      // Capture the first sentence while the connection opens. Drop leading quiet frames.
      if (!pending.length && !pcm.some(n => Math.abs(n) > 400)) return;
      if (pending.length >= 300) return onError(new Error("Connection took too long. Resume and try again."));
      pending.push(pcm);
      return;
    }
    if (socket.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 480000) return onError(new Error("Audio connection is slow. Resume to retry."));
    sendFrame(pcm);
  }
  const playing = new Set<AudioBufferSourceNode>();
  const openInput = () => microphone(context, signal, streamFrame, onError,
    () => { if (!signal.aborted) events.onState("listening"); }, sample?.audio).catch(onError);
  // The sample should play only after the service is ready.
  if (!sample) void openInput();

  const session = managed
    ? await api<{url: string; callId: string}>(path, "POST", {type: "start"})
    : await api<{token: string; settings: object}>(path, "POST", {type: "start"});
  const callId = "callId" in session ? session.callId : undefined;
  const release = () => {
    if (callId) void fetch(path, {method: "POST", keepalive: true, headers: {"Content-Type":"application/json"},
      body: JSON.stringify({type:"end", callId})}).catch(() => {});
  };
  if (signal.aborted) return release();
  const socket = "url" in session ? new WebSocket(session.url)
    : new WebSocket("wss://agent.deepgram.com/v1/agent/converse", ["bearer", session.token]);
  socket.binaryType = "arraybuffer";
  let cursor = 0;
  let turn = "";
  let caption = "";
  let queue = Promise.resolve();
  let speaking = false;
  let done = false;
  function finishSample() {
    if (sample && done && !playing.size && !signal.aborted) void queue.then(sample.finish);
  }
  const cancelled = new Set<string>();
  const send = (message: object) => {
    if (!signal.aborted && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  const startup = setTimeout(() => onError(new Error(`${provider} didn't connect. Try again.`)), 12000);
  const timeout = setTimeout(() => onError(new Error(sample ? "Sample timed out." : "Call paused after five minutes. Resume to continue.")), sample ? 30000 : 300000);
  function interrupt() {
    for (const node of playing) node.stop();
    playing.clear();
    cursor = 0;
    events.onLevel(0);
  }
  signal.addEventListener("abort", () => {
    clearTimeout(startup);
    clearTimeout(timeout);
    interrupt();
    if (managed && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(packet("client.action.interaction_end")));
    socket.close();
    release();
  }, { once: true });

  // Audio never waits for an HTTP call. Only transcripts and tool effects are serialized.
  function enqueue(task: () => Promise<void>) {
    queue = queue.then(async () => { if (!signal.aborted) await task(); }).catch(onError);
  }
  function show(result: Result) {
    if (!signal.aborted && result.message) events.onMessage(result.message);
  }
  function play(bytes: ArrayBuffer) {
    if (!bytes.byteLength) return;
    const samples = new Int16Array(bytes);
    const buffer = context.createBuffer(1, samples.length, managed ? 16000 : 24000);
    const channel = buffer.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      channel[i] = samples[i] / 32768;
      peak = Math.max(peak, Math.abs(channel[i]));
    }
    events.onLevel(peak);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    if (!playing.size) events.onState("speaking");
    playing.add(source);
    source.onended = () => {
      source.disconnect();
      if (playing.delete(source) && !playing.size && !signal.aborted) {
        events.onLevel(0);
        events.onState("listening");
        finishSample();
      }
    };
    cursor = Math.max(context.currentTime + .025, cursor);
    source.start(cursor);
    cursor += buffer.duration;
  }
  function beginStreaming() {
    if (ready || signal.aborted) return;
    clearTimeout(startup);
    ready = true;
    for (const frame of pending) sendFrame(frame);
    pending.length = 0;
    if (sample) void openInput();
  }
  socket.onopen = () => {
    if ("settings" in session) return send(session.settings);
    send(packet("client.action.interaction_start", {agent_variables: {twiggy_call: callId}}));
    // Sarvam can start audio without a separate interaction_connected acknowledgement.
    beginStreaming();
  };
  socket.onclose = () => { if (!signal.aborted) onError(new Error(`${provider} disconnected. Resume to reconnect.`)); };
  socket.onmessage = ({ data }) => {
    if (signal.aborted) return;
    if (data instanceof ArrayBuffer) { if (!speaking) play(data); return; }
    const event = JSON.parse(data);
    if (managed) {
      switch (event.type) {
        case "server.system.ping": return send(packet("client.system.pong", {event_id: event.event_id}));
        case "server.action.interaction_connected": event.type = "SettingsApplied"; break;
        case "server.event.user_interrupt":
        case "server.event.user_speech_start": event.type = "UserStartedSpeaking"; break;
        case "server.event.user_speech_end": speaking = false; return;
        case "server.event.transcription":
          if (event.role === "bot") event.role = "assistant";
          event.type = "ConversationText";
          break;
        case "server.media.audio_chunk":
          if (!speaking && event.audio_base64) {
            const raw = atob(event.audio_base64);
            play(Uint8Array.from(raw, c => c.charCodeAt(0)).buffer);
          }
          return;
        case "server.event.tool_call":
          return enqueue(async () => {
            if (turn) show(await api<Result>(path, "POST", { type: "sync", turn, callId }));
          });
        case "server.action.interaction_end": return socket.close();
        default: return;
      }
    }
    switch (event.type) {
      case "SettingsApplied":
        beginStreaming();
        break;
      case "AgentAudioDone":
        done = true;
        finishSample();
        break;
      case "UserStartedSpeaking":
        speaking = true;
        events.onCaption("");
        interrupt();
        events.onState("listening");
        break;
      case "ConversationText": {
        const text = event.content?.trim();
        if (!text) break;
        if (event.role === "user") {
          speaking = false;
          caption = "";
          events.onHeard(text);
          events.onCaption("");
          events.onState("thinking");
          enqueue(async () => {
            const result = await api<Result>(path, "POST", { type: "user", text, callId });
            turn = result.message!.id;
            show(result);
          });
        } else if (event.role === "assistant" && !speaking) {
          caption = (caption + " " + text).trim();
          events.onCaption(caption);
          enqueue(async () => { if (turn) show(await api<Result>(path, "POST", { type: "assistant", turn, text, callId })); });
        }
        break;
      }
      case "FunctionCallCancelled":
        for (const call of event.functions) cancelled.add(call.id);
        break;
      case "FunctionCallRequest":
        for (const call of event.functions) {
          if (call.client_side === false) continue;
          const { id, name } = call;
          enqueue(async () => {
            if (cancelled.has(id)) return;
            if (sample && name !== "view_cart") return onError(new Error("Sample stopped. Only cart lookup is allowed."));
            const result = turn ? await api<Result>(path, "POST", {
              type: "tool", turn, id, name, input: JSON.parse(call.arguments || "{}"),
            }) : { content: "Wait for the user to speak." };
            show(result);
            if (!cancelled.has(id)) send({ type: "FunctionCallResponse", id, name, content: result.content });
          });
        }
        break;
      case "Error":
        onError(new Error("Deepgram rejected the voice session. Check your plan or switch to Sarvam."));
    }
  };
}
