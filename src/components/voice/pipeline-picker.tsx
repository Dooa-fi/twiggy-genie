"use client";

import { Check, ChevronDown } from "lucide-react";
import { useId } from "react";
import { rupeesPerMinute, type Pipeline, type PipelineId } from "@/lib/voice-pipelines";

/** Choose how Talk listens, thinks and speaks, with what each choice is made of and costs. */
export function PipelinePicker({ pipelines, chosen, onChoose }: { pipelines: Pipeline[]; chosen: Pipeline; onChoose: (id: PipelineId) => void }) {
  const id = useId();
  return (
    <>
      <button type="button" popoverTarget={id} title="Choose a voice pipeline"
        className="flex min-h-11 min-w-0 items-center gap-1 rounded-lg px-2 text-xs text-muted hover:bg-soft hover:text-ink">
        <span className="truncate"><span className="max-sm:sr-only">{chosen.label} · </span>{rupeesPerMinute(chosen.perMinute)}</span>
        <ChevronDown aria-hidden className="size-3.5 shrink-0" />
      </button>
      <div id={id} popover="auto" role="dialog" aria-label="Voice pipeline" className="pipeline-menu">
        <p className="px-3 pt-2 pb-1 text-sm font-semibold">Voice pipeline</p>
        {pipelines.map((p) => (
          <button key={p.id} type="button" popoverTarget={id} popoverTargetAction="hide" aria-pressed={p.id === chosen.id} onClick={() => onChoose(p.id)}
            className="flex w-full items-start gap-3 rounded-xl p-3 text-left hover:bg-soft aria-pressed:bg-soft">
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-3">
                <span className="font-semibold">{p.label}</span>
                <span className="shrink-0 text-sm tabular-nums">{rupeesPerMinute(p.perMinute)} <span className="text-muted">· ₹{Math.round(p.perMinute * 60)}/hr</span></span>
              </span>
              {"agent" in p.parts
                ? <span className="mt-1 block text-sm text-muted">{p.parts.agent}</span>
                : (
                  <span className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-sm text-muted">
                    <span>Hears</span><span className="text-ink">{p.parts.stt}</span>
                    <span>Thinks</span><span className="text-ink">{p.parts.llm}</span>
                    <span>Speaks</span><span className="text-ink">{p.parts.tts}</span>
                  </span>
                )}
            </span>
            <Check aria-hidden className={`mt-1 size-4 shrink-0 ${p.id === chosen.id ? "" : "invisible"}`} />
          </button>
        ))}
        <a href="/evals" className="block px-3 pt-1 pb-2 text-sm text-muted underline underline-offset-4">How these costs are worked out</a>
      </div>
    </>
  );
}
