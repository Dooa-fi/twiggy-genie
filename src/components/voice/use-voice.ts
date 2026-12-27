"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { isYes } from "@/agent/consent";
import type { AgentMessage } from "@/agent/types";
import { realtimeCall } from "./realtime";
import { liveInput } from "./live-input";
import { errorText } from "@/lib/client";
import { availablePipelines, PIPELINES, type PipelineId, type VoiceServices } from "@/lib/voice-pipelines";
import { listen, providers, Speaker, synthesize, transcribeClip } from "./speech";
import { isGoodbye, orderPlaced } from "./voice-results";

export type { VoiceServices };
const PIPELINE_KEY = "voice-pipeline";

export type VoiceState = "off" | "paused" | "opening" | "sample" | "transcribing" | "listening" | "thinking" | "speaking";

type Options = {
  busy: boolean;
  previewVisible: boolean;
  services: VoiceServices;
  onMessage: (message: AgentMessage) => void;
  onDraft: (text: string) => void;
  onSaid: (text: string, spoken: boolean) => void;
};

const never = () => () => {};

export function useVoice({ busy, previewVisible, services, onDraft, onSaid, onMessage }: Options) {
  const callbacks = useRef({ onDraft, onSaid, previewVisible });
  useEffect(() => { callbacks.current = { onDraft, onSaid, previewVisible }; });

  const pipelines = availablePipelines(services);
  const [chosen, setChosen] = useState<PipelineId | null>(null);
  const saved = useSyncExternalStore(never, () => { try { return localStorage.getItem(PIPELINE_KEY); } catch { return null; } }, () => null);
  // A saved choice wins, then the managed Sarvam agent, then the cheapest chain.
  const pipeline = pipelines.find((p) => p.id === (chosen ?? saved)) ?? pipelines.find((p) => p.id === "agent-sarvam") ?? pipelines[0] ?? PIPELINES[2];
  const deepgram = pipeline.id === "agent-deepgram";
  const managed = pipeline.id === "agent-sarvam";
  if (pipeline.speech) Object.assign(providers, pipeline.speech);
  function choosePipeline(id: PipelineId) {
    setChosen(id);
    try { localStorage.setItem(PIPELINE_KEY, id); } catch { /* a private window still works for this visit */ }
  }
  const supported = useSyncExternalStore(never, () => Boolean((managed || deepgram || (services.transcribe && services.speak && window.MediaRecorder)) && navigator.mediaDevices && window.AudioContext), () => false);
  const [state, setState] = useState<VoiceState>("off");
  const [error, setError] = useState("");
  const volume = useRef(0); // read by the wave on every frame, so it must not cause renders
  const speaker = useRef<Speaker | null>(null);
  const ears = useRef<AbortController | null>(null);
  const finish = useRef<AbortController | null>(null);
  const demo = useRef(false);

  const setVolume = (value: number) => { volume.current = value; };

  const [mode, setMode] = useState<"live" | "demo" | null>(null);
  const [caption, setCaption] = useState("");
  const playbackFailed = useRef(false);
  const submit = useRef(false);

  const [heard, setHeard] = useState("");
  const [partial, setPartial] = useState("");
  const [queued, setQueued] = useState("");
  const listening = useRef(false);
  const lead = useRef("");
  const waiting = useRef(false);
  const interrupted = useRef(false);
  const playback = useRef(0);
  const micVolume = useRef(0);
  /** Set once an order is placed. The call hangs up after the receipt is read. */
  const ending = useRef(false);

  // Serialize tool runs even when someone starts speaking during a search.
  useEffect(() => {
    if (!busy && queued && ears.current && !listening.current) {
      const timer = setTimeout(() => {
        if (listening.current || !ears.current) return;
        setQueued("");
        lead.current = "";
        playbackFailed.current = false;
        waiting.current = true;
        interrupted.current = false;
        callbacks.current.onSaid(queued, true);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [busy, queued]);

  function pause() {
    playback.current++;
    interrupted.current = true;
    listening.current = false;
    micVolume.current = 0;
    setQueued("");
    setPartial("");
    ears.current?.abort();
    ears.current = null;
    speaker.current?.hush();
    setState("paused");
  }

  async function dictate() {
    if (ears.current) return;
    const session = new AbortController();
    ears.current = session;
    finish.current = new AbortController();
    submit.current = false;
    setError("");
    setState("opening");
    try {
      const text = await listen({
        onVolume: setVolume, signal: session.signal, finish: finish.current.signal,
        onReady: () => setState("listening"),
        onRecorded: () => setState("transcribing"),
      });
      if (session.signal.aborted) return;
      ears.current = null;
      setState("off");
      if (text && submit.current) callbacks.current.onSaid(text, false);
      else if (text) callbacks.current.onDraft(text);
    } catch (e) {
      if (session.signal.aborted) return;
      setError(errorText(e));
      stop();
    }
  }

  function connect() {
    const active = speaker.current;
    if (!active || ears.current) return;
    const session = new AbortController();
    ears.current = session;
    setError("");
    setState("opening");
    let beforeReply = false;
    const fail = (error: unknown) => {
      if (session.signal.aborted) return;
      setError(errorText(error));
      pause();
    };
    if (deepgram || managed) {
      let hangUp: ReturnType<typeof setTimeout> | undefined;
      session.signal.addEventListener("abort", () => clearTimeout(hangUp), { once: true });
      void realtimeCall(active.context, {
        managed,
        signal: session.signal,
        onMessage: message => { onMessage(message); if (orderPlaced(message)) ending.current = true; },
        // Give the agent a moment to start reading the receipt before hanging up.
        onState: next => {
          setState(next);
          clearTimeout(hangUp);
          if (next === "listening" && ending.current) hangUp = setTimeout(() => { if (!session.signal.aborted) stop(); }, 1500);
        },
        onHeard: text => {
          setHeard(text);
          if (!callbacks.current.previewVisible && isGoodbye(text)) stop();
        },
        onCaption: setCaption,
        onLevel: setVolume, onError: fail,
      }).catch(fail);
      return;
    }
    void liveInput(active.context, {
      signal: session.signal,
      playing: () => active.playing,
      onReady: () => setState("listening"),
      onLevel: level => { micVolume.current = level; },
      onStart: () => {
        beforeReply = waiting.current && !callbacks.current.previewVisible;
        interrupted.current = true;
        listening.current = true;
        playback.current++;
        active.hush();
        setPartial("…");
        setState("listening");
      },
      onCaption: setPartial,
      onFinal: text => {
        listening.current = false;
        if (!text) {
          setPartial("");
          setState("listening");
          return;
        }
        setHeard(text);
        setPartial("");
        if (!callbacks.current.previewVisible && isGoodbye(text)) return stop();
        // An early yes cannot approve a preview that was still being generated.
        if (beforeReply && isYes(text)) {
          setCaption("Please ask me to review the cart before confirming.");
          setQueued("");
          return;
        }
        setCaption("");
        setState("thinking");
        setQueued(previous => previous ? previous + " " + text : text);
      },
      onError: fail,
      onIdle: pause,
    }).catch(fail);
  }

  function start() {
    if (speaker.current || ears.current) return;
    ending.current = false;
    setCaption("");
    setHeard("");
    waiting.current = false;
    setMode("live");
    speaker.current = new Speaker(setVolume, message => {
      playbackFailed.current = true;
      setError(message);
    }, (deepgram || managed) ? 16000 : undefined);
    connect();
  }

  function resume() {
    if (state === "paused") connect();
  }

  function finishRecording(send: boolean) {
    if (state !== "listening" || !finish.current || finish.current.signal.aborted) return;
    submit.current = send;
    finish.current.abort();
  }

  function stop() {
    if (speaker.current && !demo.current) setError("");
    pause();
    waiting.current = false;
    demo.current = false;
    setMode(null);
    speaker.current?.close();
    speaker.current = null;
    setState("off");
  }

  // Start a complete recommendation while the model writes the remaining options.
  // Never read speculative checkout text or let an interrupted turn resume.
  function readLead(text: string) {
    if (!waiting.current || interrupted.current || lead.current || demo.current) return;
    const first = text.trimStart().match(/^.{0,125}?(?:₹\s*\d+|\d+\s*(?:rupees|रुपये)).{0,55}?(?:[.!।](?=\s)|\n)/is)?.[0]?.trim();
    if (!first || !/₹|rupees|रुपये/i.test(first)) return;
    lead.current = first;
    void speaker.current?.say(first);
  }

  async function answer(text: string, placed = false) {
    // A direct menu reply may finish before React renders its first streaming update.
    if (text.length > 100 && /^.{1,90} for ₹\d+\. /i.test(text)) readLead(text);
    waiting.current = false;
    const active = speaker.current;
    if (!active || (!demo.current && (interrupted.current || !ears.current))) return;
    const id = ++playback.current;
    setCaption(text);
    setState("speaking");
    const reply = text.trimStart();
    await active.say(reply.startsWith(lead.current) ? reply.slice(lead.current.length).trim() : text);
    if (active !== speaker.current || id !== playback.current) return;
    if (demo.current || placed) return stop();
    // Keep talking in a background tab. Only a reply that couldn't play needs a tap.
    if (playbackFailed.current) return pause();
    setState("listening");
  }

  /** Runs one hands-free sample without opening the microphone or accepting arbitrary commands. */
  async function testVoice() {
    setError("");
    setMode("demo");
    setCaption("Show me my cart.");
    setState("sample");
    demo.current = true;
    const active = new Speaker(setVolume, setError, deepgram ? 16000 : undefined);
    speaker.current = active;
    ears.current = new AbortController();
    const { signal } = ears.current;
    try {
      const audio = await synthesize("Show me my cart.", signal);
      if (deepgram) {
        const sample = await active.context.decodeAudioData(audio);
        if (signal.aborted) return;
        await realtimeCall(active.context, {
          signal, onMessage, onState: setState, onHeard: setHeard, onCaption: setCaption, onLevel: setVolume,
          sample: { audio: sample, finish: () => { if (!signal.aborted) stop(); } },
          onError: error => {
            if (signal.aborted) return;
            setError(errorText(error));
            stop();
          },
        });
        return;
      }
      const file = new File([audio], "sample.mp3", { type: "audio/mpeg" });
      await active.play(audio, signal);
      if (signal.aborted) return;
      setState("transcribing");
      const text = await transcribeClip(file, signal);
      if (signal.aborted) return;
      if (!/^show me my cart[.!?]?$/i.test(text.trim())) throw new Error(`Heard “${text}”. Demo stopped before sending.`);
      setState("thinking");
      callbacks.current.onSaid(text, true);
    } catch (e) {
      if (signal.aborted) return;
      setError(errorText(e));
      stop();
    }
  }

  useEffect(() => () => {
    demo.current = false;
    ears.current?.abort();
    ears.current = null;
    speaker.current?.close();
    speaker.current = null;
  }, []);

  return {
    managed, deepgram, pipeline, pipelines, choosePipeline, canDictate: !!services.transcribe,
    supported, state, error, volume, inCall: state !== "off",
    start, conversation: !!mode, caption, pause, resume, isDemo: mode === "demo", dictate, heard, partial, micVolume,
    finishRecording, testVoice, stop, readLead, answer,
  };
}
