"use client";

import { Braces, ChevronRight, Coins, Lock, Play, Plug, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { chatCosts } from "@/agent/cost";
import type { AgentMessage } from "@/agent/types";
import type { ApiRoute } from "@/lib/api-routes";
import { api, errorText } from "@/lib/client";
import { ConnectAssistant } from "./connect-assistant";

/* eslint-disable @typescript-eslint/no-explicit-any -- JSON schemas and raw responses, only for display */
type Tool = { name: string; description?: string; inputSchema: any; outputSchema?: any; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } };
type Info = { routes: { group: string; routes: ApiRoute[] }[]; tools: Tool[] };
export type PanelTab = "api" | "mcp" | "cost";

const TABS: { id: PanelTab; label: string; icon: typeof Plug }[] = [
  { id: "api", label: "API routes", icon: Braces },
  { id: "mcp", label: "MCP server", icon: Plug },
  { id: "cost", label: "Cost", icon: Coins },
];

/** Buttons for the top bar. They open one sheet, whose tabs reach everything, so phones need only one button. */
export function DeveloperButtons({ loggedIn, onTestVoice, messages = [] }: { loggedIn: boolean; onTestVoice?: () => void; messages?: AgentMessage[] }) {
  const [tab, setTab] = useState<PanelTab | null>(null);
  return (
    <>
      <button type="button" onClick={() => setTab("mcp")} title="MCP, API routes and costs" className="btn-bar text-muted hover:text-ink"><Plug aria-hidden className="size-[18px]" /><span className="max-md:sr-only">MCP</span></button>
      {tab && <DeveloperPanel tab={tab} onTestVoice={onTestVoice} onTab={setTab} onClose={() => setTab(null)} loggedIn={loggedIn} messages={messages} />}
    </>
  );
}

type PanelProps = { onTestVoice?: () => void; tab: PanelTab; onTab: (tab: PanelTab) => void; onClose: () => void; loggedIn: boolean; messages: AgentMessage[] };

function DeveloperPanel({ tab, onTab, onClose, onTestVoice, loggedIn, messages }: PanelProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState("");

  const load = () => api<Info>("/api/developer").then((loaded) => { setInfo(loaded); setError(""); }).catch((e) => setError(errorText(e)));
  useEffect(() => {
    dialog.current?.showModal();
    void load();
  }, []);

  return (
    <dialog ref={dialog} onClose={onClose} onClick={(e) => { if (e.target === dialog.current) dialog.current.close(); }} aria-label="Developer details"
      className="sheet fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-[min(680px,100vw)] max-w-none bg-card text-ink">
      <div className="flex h-full flex-col">
        <header className="flex items-center gap-1 border-b border-line px-3 py-2 sm:px-5">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => onTab(id)} aria-pressed={tab === id} className={`btn px-3 max-sm:px-1.5 max-sm:text-sm ${tab === id ? "bg-soft" : "text-muted hover:text-ink"}`}>
              <Icon aria-hidden className="size-[18px] max-sm:hidden" />{label}
            </button>
          ))}
          <button onClick={() => dialog.current?.close()} aria-label="Close" className="btn ml-auto size-11 p-0 hover:bg-soft"><X aria-hidden className="size-5" /></button>
        </header>
        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-7">
          {tab === "api" && onTestVoice && (
            <section className="mb-6 rounded-2xl border border-line p-4">
              <h2 className="font-semibold">Voice demo</h2>
              <p className="my-2 text-sm text-muted">Play “Show me my cart” through the selected Talk provider and hear Genie’s reply. Uses credits. The microphone stays off.</p>
              <button className="btn-primary text-sm" onClick={() => { onClose(); onTestVoice(); }}><Play size={16} />Test voice</button>
            </section>
          )}
          {tab === "cost" && <Cost messages={messages} />}
          {tab !== "cost" && error && <div role="alert"><p>{error}</p><button onClick={load} className="btn-quiet mt-3">Try again</button></div>}
          {tab !== "cost" && !info && !error && <p role="status" className="working w-fit">Loading</p>}
          {info && tab === "api" && <Routes groups={info.routes} loggedIn={loggedIn} />}
          {info && tab === "mcp" && <Mcp tools={info.tools} loggedIn={loggedIn} />}
        </div>
      </div>
    </dialog>
  );
}

const METHOD_COLOR = { GET: "text-leaf", POST: "text-[#96630a] dark:text-mango", PATCH: "text-[#96630a] dark:text-mango", DELETE: "text-tomato" };

function Routes({ groups, loggedIn }: { groups: Info["routes"]; loggedIn: boolean }) {
  return (
    <>
      <h2 className="text-3xl">API routes</h2>
      <p className="mt-1 text-muted">Everything the app does goes through these. Send a login cookie or an <code className="font-mono text-[14px]">Authorization: Bearer</code> token.</p>
      {groups.map(({ group, routes }) => (
        <section key={group} className="mt-7">
          <h3 className="text-xl">{group}</h3>
          <ul className="mt-1 divide-y divide-line">{routes.map((route) => <Route key={route.method + route.path} route={route} loggedIn={loggedIn} />)}</ul>
        </section>
      ))}
    </>
  );
}

function Route({ route, loggedIn }: { route: ApiRoute; loggedIn: boolean }) {
  const [result, setResult] = useState("");
  // Only reads with nothing to fill in can be run from here, so a click never changes anything.
  const canRun = route.method === "GET" && !route.path.includes("[") && route.path !== "/api/developer" && (loggedIn || !route.login);

  async function run() {
    const started = performance.now();
    const response = await fetch(route.path);
    const body = await response.json().catch(() => null);
    setResult(`${response.status} in ${Math.round(performance.now() - started)} ms\n\n${JSON.stringify(body, null, 2)}`);
  }

  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <span className={`w-16 shrink-0 pt-0.5 font-mono text-[13px] font-semibold ${METHOD_COLOR[route.method]}`}>{route.method}</span>
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[14px] font-semibold break-all">{route.path}{route.login && <Lock aria-label="Needs login" className="ml-2 inline size-3.5 text-muted" />}</p>
          <p className="text-[15px] text-muted">{route.about}</p>
        </div>
        {canRun && <button onClick={run} aria-label={`Run ${route.path}`} className="btn-quiet px-3 text-[15px]"><Play aria-hidden className="size-3.5" />Run</button>}
      </div>
      {result && <pre className="mt-2 max-h-72 overflow-auto rounded-xl bg-code p-3 font-mono text-[12.5px] break-words whitespace-pre-wrap text-[#eef4ea]">{result}</pre>}
    </li>
  );
}

function Mcp({ tools, loggedIn }: { tools: Tool[]; loggedIn: boolean }) {
  const endpoint = `${location.origin}/mcp`;
  return (
    <>
      <h2 className="text-3xl">MCP server</h2>
      <p className="mt-1 text-muted">Your agent uses these same tools. Connect Claude, Cursor or any other assistant and it follows the same diet, allergy and confirmation rules.</p>
      <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1">
        <dt className="text-muted">Address</dt><dd className="font-mono text-[14px] font-semibold break-all">{endpoint}</dd>
        <dt className="text-muted">Type</dt><dd>Streamable HTTP, stateless</dd>
        <dt className="text-muted">Login</dt><dd>One bearer token per user</dd>
      </dl>
      {loggedIn ? <ConnectAssistant endpoint={endpoint} /> : <p className="mt-4">Log in to create an access token.</p>}

      <h3 className="mt-9 text-xl">{tools.length} tools</h3>
      <ul className="mt-1 divide-y divide-line">
        {tools.map((tool) => (
          <li key={tool.name}>
            <details className="group">
              <summary className="flex items-start gap-2 py-3">
                <ChevronRight aria-hidden className="mt-1 size-4 shrink-0 text-muted transition-transform group-open:rotate-90" />
                <span className="flex-1">
                  <span className="font-mono text-[14px] font-semibold">{tool.name}</span>
                  <span className="block text-[15px] text-muted">{tool.annotations?.readOnlyHint ? "Only reads" : tool.annotations?.destructiveHint ? "Places or cancels orders" : "Makes a change"}</span>
                </span>
              </summary>
              <div className="mb-4 ml-6 space-y-3">
                <p>{tool.description}</p>
                <Fields title="Takes" schema={tool.inputSchema} />
                <Fields title="Returns" schema={tool.outputSchema} />
              </div>
            </details>
          </li>
        ))}
      </ul>
    </>
  );
}

function Fields({ title, schema }: { title: string; schema: any }) {
  const fields = Object.entries<any>(schema?.properties ?? {});
  return (
    <div>
      <p className="font-semibold">{title}{fields.length === 0 && " nothing"}</p>
      <ul className="space-y-1">
        {fields.map(([name, field]) => (
          <li key={name} className="text-[15px]">
            <code className="font-mono text-[13.5px] font-semibold">{name}</code>{" "}
            <span className="text-muted">
              {field.enum?.join(" | ") ?? field.type ?? "object"}{title === "Takes" && !schema.required?.includes(name) && ", optional"}{field.description && `. ${field.description}`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Cost({ messages }: { messages: AgentMessage[] }) {
  const replies = messages.flatMap((m) => (m.role === "assistant" ? [m.metadata ?? {}] : []));
  const sum = (read: (m: (typeof replies)[number]) => number | undefined) => replies.reduce((total, m) => total + (read(m) ?? 0), 0);
  const { latest, subtotal, total, priced } = chatCosts(replies);
  const money = (value: number | null) => value === null ? "Unavailable" : value > 0 && value < 0.01 ? "< ₹0.01" : `₹${value.toFixed(2)}`;
  const tokens = (value: number) => value.toLocaleString("en-IN");

  return (
    <>
      <h2 className="text-3xl">What this chat costs</h2>
      <p className="mt-1 text-muted">Token counts come from the model&apos;s own reports. Estimates use Sarvam’s December 2026 rates for text. Speech is billed separately.</p>
      {replies.length === 0
        ? <p className="mt-6">Send a message and its cost shows up here.</p>
        : (
          <dl className="mt-6 divide-y divide-line [&>div]:flex [&>div]:justify-between [&>div]:gap-6 [&>div]:py-3 [&_dd]:text-right [&_dd]:font-semibold [&_dd]:tabular-nums">
            <div><dt>Latest model</dt><dd className="font-mono text-[14px]">{replies.at(-1)?.model ?? "Unknown"}</dd></div>
            <div><dt>Replies</dt><dd>{replies.length}</dd></div>
            <div><dt>Text sent to the model</dt><dd>{tokens(sum((m) => m.inputTokens))} tokens</dd></div>
            <div><dt>Of that, remembered by the provider and billed less</dt><dd>{tokens(sum((m) => m.cachedInputTokens))} tokens</dd></div>
            <div><dt>Written by the model, thinking included</dt><dd>{tokens(sum((m) => m.outputTokens))} tokens</dd></div>
            <div><dt>Latest reply</dt><dd>{money(latest)}</dd></div>
            {total !== null && <div><dt>Average per reply</dt><dd>{money(total / replies.length)}</dd></div>}
            <div className="text-xl">
              <dt>{total === null ? `Subtotal for ${priced} of ${replies.length} replies` : "Whole chat"}</dt>
              <dd>{money(subtotal)}</dd>
            </div>
          </dl>
        )}
      {priced < replies.length && <p className="mt-2 text-sm text-muted">Some replies lack usage data or a known rate. The subtotal excludes them.</p>}
    </>
  );
}
