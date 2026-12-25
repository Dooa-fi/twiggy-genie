"use client";

import type { DynamicToolUIPart } from "ai";
import {
  ChevronRight, CircleSlash, ClipboardCheck, History, ListOrdered, Navigation, PackageCheck, PackageX, Search, ShieldPlus, ShoppingBag, Sparkle,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import type { AgentMessage } from "@/agent/types";
import { readToolResult, toolSentence } from "./tool-results";

const ICONS: Record<string, LucideIcon> = {
  search_restaurants: Search, get_menu: ListOrdered, add_to_cart: ShoppingBag, update_cart_item: ShoppingBag, view_cart: ShoppingBag,
  preview_order: ClipboardCheck, place_order: PackageCheck, track_order: Navigation, cancel_order: PackageX, get_past_orders: History, add_allergen: ShieldPlus,
};

const formatMs = (ms: number) => (ms < 1000 ? `${Math.max(1, Math.round(ms))} ms` : `${(ms / 1000).toFixed(1)} s`);

/** Show only actual MCP calls. Token costs and raw inputs are available on demand. */
export function AgentSteps({ message, working, latest }: { message: AgentMessage; working: boolean; latest: boolean }) {
  const calls = message.parts.filter((part): part is DynamicToolUIPart => part.type === "dynamic-tool");
  if (!calls.length) return working && !message.parts.some((p) => p.type === "text") ? <Waiting /> : null;

  const total = message.metadata?.totalMs;
  const summary = `${calls.length} tool call${calls.length === 1 ? "" : "s"}${total === undefined ? "" : " in " + formatMs(total)}`;

  return (
    // Older replies fold up so the conversation stays easy to scan.
    <details className="group/steps text-[15px]" open={latest}>
      <summary className="inline-flex items-center gap-1 rounded-lg py-0.5 font-semibold text-muted hover:text-ink">
        {working ? <span className="working">Working on it</span> : summary}
        <ChevronRight aria-hidden className="size-4 transition-transform group-open/steps:rotate-90" />
      </summary>
      <ol className="mt-1.5 ml-2 border-l border-line">
        {calls.map((part) => <ToolStep key={part.toolCallId} part={part} ms={message.metadata?.toolMs?.[part.toolCallId]} />)}
      </ol>
    </details>
  );
}

function ToolStep({ part, ms }: { part: DynamicToolUIPart; ms?: number }) {
  const { data, error } = readToolResult(part);
  const running = !data && !error;
  const Icon = error ? CircleSlash : ICONS[part.toolName] ?? Search;
  return (
    <li className="-ml-3 text-ink/85">
      <details>
        <summary className="flex items-start gap-2 rounded-lg py-1 pr-1 hover:text-ink">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-paper">
            <Icon aria-hidden className={`size-4 ${error ? "text-tomato" : running ? "text-mango" : "text-leaf"}`} />
          </span>
          <span className={`flex-1 ${running ? "working" : ""}`}>{toolSentence(part)}</span>
          {ms !== undefined && <span className="shrink-0 text-[13px] text-muted tabular-nums">{formatMs(ms)}</span>}
        </summary>
        <div className="mb-2 ml-8 rounded-xl border border-line bg-card p-3 font-mono text-[12.5px] leading-normal">
          <p className="font-semibold">{part.toolName}</p>
          <pre className="mt-1 max-h-60 overflow-auto break-words whitespace-pre-wrap text-muted">
            {JSON.stringify({ input: part.input, output: error ?? data }, null, 2)}
          </pre>
        </div>
      </details>
    </li>
  );
}

/** Shown before the first part of a reply arrives. */
export function Waiting() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p role="status" className="flex items-center gap-2 text-[15px] font-semibold">
      <Sparkle aria-hidden className="size-4 text-mango" />
      <span className="working">Thinking{seconds > 1 && ` for ${seconds}s`}</span>
    </p>
  );
}
