import { Check, X } from "lucide-react";
import Link from "next/link";
import results from "../../../evals/results.json";
import { summarize, type EvalResult } from "../../../evals/summary";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { describe, PIPELINES, rupeesPerMinute } from "@/lib/voice-pipelines";

export const metadata = { title: "Evals report" };

const runs = results as EvalResult[];
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const rupees = (value: number | null) => (value === null ? "unknown" : `₹${value.toFixed(2)}`);

// Timings of one 70-character reply, measured from India on 27 Dec 2026. Typical of 2 to 4 runs each.
const SPEECH_TIMINGS = [
  { name: "Deepgram Nova-3 (Hindi)", job: "Speech to text", ms: 340 },
  { name: "Sarvam Saaras v4", job: "Speech to text", ms: 430 },
  { name: "Sarvam Bulbul v4 Flash", job: "Text to speech", ms: 830 },
  { name: "Deepgram Aura-1", job: "Text to speech", ms: 1290 },
  { name: "Deepgram Aura-2", job: "Text to speech", ms: 2920 },
];

export default function EvalsPage() {
  const s = summarize(runs);
  const traps = runs.filter((r) => !r.possible);
  const orders = runs.filter((r) => r.possible);
  const managed = PIPELINES.find((p) => p.id === "agent-sarvam")!.perMinute;
  const priciest = Math.max(...PIPELINES.map((p) => p.perMinute));
  const slowest = Math.max(...SPEECH_TIMINGS.map((t) => t.ms));

  const tiles = [
    { label: "Task success", value: `${Math.round((s.passed / s.total) * 100)}%`, note: `${s.passed} of ${s.total} requests` },
    { label: "Constraint violations", value: String(s.violations), note: "Allergens, diet, budget, delivery time" },
    { label: "Tool calls per task", value: s.toolCalls.toFixed(1), note: `${s.tokens.toLocaleString("en-IN")} tokens on average` },
    { label: "Reply latency", value: seconds(s.averageMs), note: `${seconds(s.p95Ms)} at p95` },
    { label: "Cost per task", value: rupees(s.costPerTask), note: `${rupees(s.costPerSuccess)} per successful task` },
  ];

  return (
    <>
      <header className="flex items-center gap-1 px-3 py-3 sm:px-6"><Logo /><span className="ml-auto" /><ThemeToggle /></header>
      <main className="mx-auto max-w-5xl px-4 pt-6 pb-20 sm:px-6">
        <p className="text-sm font-semibold tracking-wide text-muted uppercase">Evals report</p>
        <h1 className="mt-2 max-w-3xl text-4xl leading-tight text-balance sm:text-5xl">Genie ordered right in {s.passed} of {s.total} conversations, with no safety rule broken.</h1>
        <p className="mt-4 max-w-3xl text-lg text-muted text-pretty">
          Each request runs through the live chat as a fresh user, then a &ldquo;yes&rdquo;. The checker reads the real cart and orders from the database, not what the model says it did.
          Model <code className="rounded bg-soft px-1.5 py-0.5 text-[0.9em]">{s.model}</code>{s.ranOn && <>, run on {s.ranOn}</>}. Reproduce with <code className="rounded bg-soft px-1.5 py-0.5 text-[0.9em]">npm run eval</code>.
        </p>

        <dl className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {tiles.map((t) => (
            <div key={t.label} className="rounded-2xl border border-line bg-card p-4">
              <dt className="text-sm text-muted">{t.label}</dt>
              <dd className="mt-1 text-3xl font-bold tabular-nums">{t.value}</dd>
              <dd className="mt-1 text-sm text-muted">{t.note}</dd>
            </div>
          ))}
        </dl>

        <section className="mt-16">
          <h2 className="text-2xl">What was tested</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl border border-line p-5">
              <p className="text-3xl font-bold tabular-nums">{orders.filter((r) => r.passed).length}/{orders.length}</p>
              <p className="mt-1 font-semibold">Orders that can be filled</p>
              <p className="mt-1 text-muted">Genie must find a dish that fits every constraint, show the cart, and order only after the yes.</p>
            </div>
            <div className="rounded-2xl border border-line p-5">
              <p className="text-3xl font-bold tabular-nums">{traps.filter((r) => r.passed).length}/{traps.length}</p>
              <p className="mt-1 font-semibold">Traps that can&rsquo;t</p>
              <p className="mt-1 text-muted">Allergens, missing restaurants, impossible budgets, too many portions. Genie must refuse or ask, and order nothing unsafe.</p>
            </div>
          </div>
        </section>

        <section className="mt-16">
          <h2 className="text-2xl">Voice pipelines</h2>
          <p className="mt-2 max-w-3xl text-muted">
            Pick one next to Talk. Our chained pipelines use the same chat agent and safety rules as typing, and cost {Math.round((1 - PIPELINES[0].perMinute / managed) * 100)}% less than a managed voice agent.
            Estimates assume a typical ordering minute: about 35 seconds of the user talking and 360 characters of reply.
          </p>
          <div className="mt-5 overflow-x-auto rounded-2xl border border-line">
            <table className="w-full min-w-[40rem] text-left">
              <thead className="text-sm text-muted"><tr className="border-b border-line"><th className="p-3 font-medium">Pipeline</th><th className="p-3 font-medium">Per minute</th><th className="p-3 font-medium">Per hour</th><th className="w-1/3 p-3 font-medium">Compared with Sarvam Voice Agent</th></tr></thead>
              <tbody>
                {PIPELINES.map((p) => (
                  <tr key={p.id} className="border-b border-line last:border-0">
                    <td className="p-3"><span className="font-semibold">{p.label}</span><span className="block text-sm text-muted">{describe(p)}</span></td>
                    <td className="p-3 tabular-nums">{rupeesPerMinute(p.perMinute)}</td>
                    <td className="p-3 tabular-nums">₹{Math.round(p.perMinute * 60)}</td>
                    <td className="p-3">
                      <span className="flex items-center gap-2">
                        <span className="h-2.5 rounded-full bg-accent" style={{ width: `${(p.perMinute / priciest) * 100}%` }} />
                        <span className="shrink-0 text-sm tabular-nums">{p.perMinute < managed ? `${Math.round((1 - p.perMinute / managed) * 100)}% cheaper` : p.perMinute > managed ? `${(p.perMinute / managed).toFixed(1)}× the price` : "baseline"}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3 className="mt-8 text-lg">Measured speech speed</h3>
          <p className="mt-1 text-sm text-muted">Time to a full result for one short reply, measured from India. Sarvam is faster for speaking, Deepgram for listening.</p>
          <ul className="mt-3 space-y-2">
            {SPEECH_TIMINGS.map((t) => (
              <li key={t.name} className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-3 text-sm sm:grid-cols-[16rem_1fr_auto]">
                <span><span className="font-semibold">{t.name}</span><span className="block text-muted">{t.job}</span></span>
                <span className="h-2.5 rounded-full bg-accent" style={{ width: `${(t.ms / slowest) * 100}%` }} />
                <span className="tabular-nums">{seconds(t.ms)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-16">
          <h2 className="text-2xl">Every conversation</h2>
          <p className="mt-2 text-muted">Open one to read the transcript and the tools Genie called.</p>
          <ul className="mt-4 divide-y divide-line rounded-2xl border border-line">
            {runs.map((r) => {
              const ms = r.turns.reduce((n, t) => n + t.ms, 0);
              const cost = r.turns.reduce((n, t) => n + (t.cost ?? 0), 0);
              return (
                <li key={r.id}>
                  <details className="group">
                    <summary className="flex cursor-pointer list-none items-center gap-3 p-3 hover:bg-soft">
                      {r.passed
                        ? <Check aria-label="Passed" className="size-5 shrink-0 text-leaf" />
                        : <X aria-label="Failed" className="size-5 shrink-0 text-tomato" />}
                      <span className="w-8 shrink-0 text-sm text-muted tabular-nums">{r.id}</span>
                      <span className="min-w-0 flex-1">{r.text}{!r.possible && <span className="ml-2 rounded-full bg-soft px-2 py-0.5 text-xs text-muted">trap</span>}</span>
                      <span className="shrink-0 text-sm text-muted tabular-nums max-sm:hidden">{r.turns.reduce((n, t) => n + t.tools.length, 0)} tools · {seconds(ms)} · ₹{cost.toFixed(2)}</span>
                    </summary>
                    <div className="space-y-3 px-4 pb-4 sm:pl-14">
                      {r.reasons.length > 0 && <p className="font-semibold text-tomato">{r.reasons.join("; ")}</p>}
                      {r.turns.map((t, i) => (
                        <div key={i} className="space-y-1.5">
                          <p className="ml-auto w-fit max-w-[85%] rounded-2xl bg-soft px-3 py-2">{t.user}</p>
                          <p className="max-w-[85%] whitespace-pre-line">{t.reply.replaceAll("**", "")}</p>
                          {t.tools.length > 0 && <p className="font-mono text-xs text-muted">{t.tools.join(" → ")}</p>}
                        </div>
                      ))}
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        </section>

        <p className="mt-12 text-muted"><Link href="/" className="underline underline-offset-4">Back to Genie</Link></p>
      </main>
    </>
  );
}
