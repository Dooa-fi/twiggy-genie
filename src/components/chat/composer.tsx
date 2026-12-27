"use client";

import { ArrowUp, AudioLines, Mic, Send, SlidersHorizontal, Square, X } from "lucide-react";
import { useEffect, useState, type RefObject } from "react";
import type { useVoice, VoiceState } from "@/components/voice/use-voice";
import { VoiceWave } from "@/components/voice/voice-wave";
import { rupeesPerMinute, type PipelineId } from "@/lib/voice-pipelines";

type Props = {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  onStop: () => void;
  busy: boolean;
  voice: ReturnType<typeof useVoice>;
  /** What they eat, or empty when they haven't said yet. */
  diet: string;
  onPreferences: () => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
};

/** Where the user types, dictates, or starts a spoken conversation. */
export function Composer({ value, onChange, onSend, onStop, busy, voice, diet, onPreferences, inputRef }: Props) {
  const hint = useFoodHint(!value && !busy && !voice.inCall);
  return (
    <div>
      {voice.inCall
        ? <Call voice={voice} onStop={onStop} />
        : (
          <form onSubmit={(e) => { e.preventDefault(); onSend(); }} className="glass composer rounded-[24px] p-2.5 sm:p-4">
            <label>
              <span className="sr-only">Message your agent</span>
              <textarea
                ref={inputRef} rows={1} maxLength={1000} value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); onSend(); } }}
                placeholder={hint}
                className="field-sizing-content block max-h-44 min-h-16 w-full resize-none bg-transparent px-2 py-2 text-base sm:min-h-[4.5rem] sm:px-2.5 sm:text-lg outline-none placeholder:text-muted"
              />
            </label>
            <div className="flex items-center gap-1">
              <button type="button" onClick={onPreferences} title="Food preferences" className="food-preferences btn mr-auto px-2 text-sm font-medium sm:px-3 text-muted hover:bg-soft hover:text-ink">
                <SlidersHorizontal aria-hidden className="size-[18px]" /><span className="truncate">{diet || "Preferences"}</span>{diet && <span className="sr-only">. Change food preferences</span>}
              </button>
              {voice.supported && voice.pipelines.length > 1 && !busy && (
                <select aria-label="Voice pipeline" title={`${voice.pipeline.parts}. About ${rupeesPerMinute(voice.pipeline.perMinute)}.`} value={voice.pipeline.id}
                  className="min-w-0 max-w-32 truncate rounded-lg bg-transparent py-2 text-xs text-muted hover:bg-soft sm:max-w-60"
                  onChange={e => voice.choosePipeline(e.target.value as PipelineId)}>
                  {voice.pipelines.map((p) => <option key={p.id} value={p.id}>{p.label} · {rupeesPerMinute(p.perMinute)}</option>)}
                </select>
              )}
              {voice.supported && voice.canDictate && (
                <button type="button" onClick={voice.dictate} disabled={busy}
                  aria-label="Dictate your message" title="Speech to text"
                  className="btn size-11 p-0 text-muted hover:bg-soft">
                  <Mic aria-hidden className="size-5" />
                </button>
              )}
              {voice.supported && !busy && (
                <button type="button" onClick={voice.start} aria-label="Talk with your agent" title="Talk with your agent" className="btn-primary gap-1.5 rounded-full px-3 text-sm font-semibold">
                  <AudioLines aria-hidden className="size-5" /><span>Talk</span>
                </button>
              )}
              {busy
                ? <button type="button" onClick={onStop} aria-label="Stop" className="btn-primary ml-1 size-12 rounded-2xl p-0"><Square aria-hidden className="size-3.5 fill-current" /></button>
                : (value.trim() || !voice.supported) && <button disabled={!value.trim() || value.length > 1000} aria-label="Send" className="btn-primary ml-1 size-11 rounded-[14px] p-0 disabled:opacity-70 sm:size-12"><Send aria-hidden className="size-5" /></button>}
            </div>
          </form>
        )}
      {value.length > 1000 && <p role="alert" className="mt-2 text-sm text-tomato">Shorten your message to 1,000 characters before sending.</p>}
      <p role="alert" className="mt-2 px-3 text-[15px] font-semibold text-tomato empty:hidden">{voice.error}</p>
    </div>
  );
}

const HINTS = ["Burger and fries", "Pizza with extra cheese", "Creamy pasta", "Something spicy", "Something tangy"];

function useFoodHint(enabled: boolean) {
  const [hint, setHint] = useState(HINTS[0]);
  useEffect(() => {
    if (!enabled || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let index = 0;
    let length = HINTS[0].length;
    let deleting = true;
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      length += deleting ? -1 : 1;
      setHint(HINTS[index].slice(0, length));
      if (!length) {
        index = (index + 1) % HINTS.length;
        deleting = false;
      } else if (length === HINTS[index].length) deleting = true;
      timer = setTimeout(tick, !length ? 280 : length === HINTS[index].length ? 1700 : deleting ? 42 : 88);
    }
    timer = setTimeout(() => { setHint(HINTS[0]); timer = setTimeout(tick, 1700); }, 0);
    return () => clearTimeout(timer);
  }, [enabled]);
  return enabled ? hint : "";
}

const CALL_TEXT: Record<VoiceState, string> = {
  off: "", paused: "Paused", opening: "Starting microphone…", sample: "Voice demo", transcribing: "Transcribing…",
  listening: "Listening", thinking: "Working on it…", speaking: "Speaking",
};

function Call({ voice, onStop }: { voice: Props["voice"]; onStop: () => void }) {
  const recording = voice.state === "listening";
  const cancel = () => {
    if (voice.state === "thinking") onStop();
    voice.stop();
  };
  return (
    <section aria-label="Voice conversation" className="flex items-center gap-2 rounded-full border border-[#484848] bg-[#343434] p-2 text-white sm:gap-3 sm:p-2.5">
      <button type="button" onClick={cancel} aria-label={recording ? "Discard recording" : "End voice"}
        className="grid size-11 shrink-0 place-items-center rounded-full border border-[#505050] hover:bg-white/10">
        <X aria-hidden strokeWidth={1.7} className="size-6" />
      </button>
      <span role="status" className={recording ? "sr-only" : "shrink-0 text-sm"}>{CALL_TEXT[voice.state]}</span>
      <VoiceWave state={voice.state} volume={voice.volume} />
      {recording && <>
        <button type="button" onClick={() => voice.finishRecording(false)} aria-label="Stop and edit transcript" title="Stop and edit transcript"
          className="grid size-11 shrink-0 place-items-center rounded-full border border-[#505050] hover:bg-white/10">
          <span aria-hidden className="size-[18px] rounded-[4px] bg-white" />
        </button>
        <button type="button" onClick={() => voice.finishRecording(true)} aria-label="Transcribe and send" title="Transcribe and send"
          className="grid size-11 shrink-0 place-items-center rounded-full bg-[#3067c6] hover:bg-[#3975dc]">
          <ArrowUp aria-hidden strokeWidth={1.8} className="size-7" />
        </button>
      </>}
    </section>
  );
}
