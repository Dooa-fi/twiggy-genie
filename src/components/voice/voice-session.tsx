"use client";

import { AudioLines, Check, Mic, MicOff, ShoppingBag, X } from "lucide-react";
import { useEffect, useRef } from "react";
import type { AgentMessage } from "@/agent/types";
import type { Cart } from "@/lib/cart";
import type { Order } from "@/lib/orders";
import { CartFlight } from "../cart/cart-flight";
import { rupees } from "@/lib/money";
import { textOf } from "../chat/message";
import { readToolResult, toolSentence } from "../chat/tool-results";
import type { useVoice } from "./use-voice";
import { foodOptions, voiceTools } from "./voice-results";
import { rupeesPerMinute } from "@/lib/voice-pipelines";

type Voice = ReturnType<typeof useVoice>;
type Props = { voice: Voice; messages: AgentMessage[]; cart: Cart; cartError: string; onEnd: () => void };

function VoiceMascot({ voice }: { voice: Voice }) {
  const avatar = useRef<HTMLDivElement>(null);
  const { volume, micVolume, state } = voice;
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0, energy = 0, last = performance.now();
    function pulse(now: number) {
      const target = Math.sqrt(Math.max(volume.current, micVolume.current));
      const tau = target > energy ? 140 : 420;
      energy += (target - energy) * (1 - Math.exp(-(now - last) / tau));
      last = now;
      avatar.current?.style.setProperty("--pulse", String(1 + energy * .065));
      frame = requestAnimationFrame(pulse);
    }
    frame = requestAnimationFrame(pulse);
    return () => cancelAnimationFrame(frame);
  }, [volume, micVolume]);
  return <div ref={avatar} aria-hidden className="mascot voice-mascot" data-state={state}><span className="mascot-food" /></div>;
}

export function VoiceSession({ voice, messages, cart, cartError, onEnd }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    const hide = () => { if (document.hidden) onEnd(); };
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [onEnd]);

  const latest = messages.at(-1);
  const reply = latest?.role === "assistant" ? textOf(latest) : "";
  const tools = voiceTools(latest);
  const step = tools.at(-1);
  const result = step && readToolResult(step);
  const pending = step && !result?.data && !result?.error;
  const choices = tools.some(t => ["add_to_cart", "update_cart_item", "preview_order", "place_order"].includes(t.toolName)) ? [] : foodOptions(tools, reply);
  const add = tools.findLast(t => t.toolName === "add_to_cart" && readToolResult(t).data);

  const placed = step?.toolName === "place_order" && result?.data;
  const receipt: Order[] = placed ? [placed, ...placed.other_orders] : [];

  const preview = step?.toolName === "preview_order" && result?.data;
  const review = preview || result?.error?.code === "ASK_AGAIN";
  const snapshot: Cart = preview?.cart ?? (step === add && add ? readToolResult(add).data : cart);
  const items = placed ? receipt.flatMap(o => o.items) : snapshot.items;
  const total = placed ? receipt.reduce((sum, o) => sum + o.total, 0) : snapshot.total;
  const paused = voice.state === "paused";
  const heard = voice.partial || voice.heard;
  const caption = voice.error || (voice.state === "thinking" ? reply || (pending && toolSentence(step)) : voice.caption);

  return (
    <dialog ref={dialog} aria-label="Genie voice" onCancel={event => { event.preventDefault(); onEnd(); }}
      className="voice-stage m-auto h-dvh max-h-dvh w-full max-w-full overflow-hidden bg-paper text-ink backdrop:backdrop-blur-sm sm:h-[min(90dvh,760px)] sm:w-[min(94vw,900px)] sm:rounded-[32px] sm:border sm:border-line">
      <CartFlight message={latest} voice />
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between px-5 pt-5 sm:px-8">
          <h2 className="flex items-center gap-2 font-semibold"><AudioLines className="size-5 text-accent" />Genie voice<span className="text-xs font-normal text-muted" title={voice.pipeline.parts}>{voice.pipeline.label} · {rupeesPerMinute(voice.pipeline.perMinute)}</span></h2>
          <span className="text-sm text-muted">{voice.isDemo ? "Sample audio" : paused ? "Mic paused" : voice.state === "opening" ? "Connecting…" : voice.state === "speaking" ? "Speaking" : voice.state === "thinking" ? "Thinking…" : "Listening"}</span>
        </header>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-4 py-4 sm:px-10">
          <div className="flex shrink-0 flex-col items-center gap-5 pt-4 pb-3">
            <VoiceMascot voice={voice} />
            <div className="flex min-h-24 w-full max-w-xl flex-col gap-3 text-base leading-snug [overflow-wrap:anywhere] sm:text-lg">
              {heard && <p className={voice.partial ? "text-center italic text-muted" : "max-w-[90%] self-end rounded-3xl bg-soft px-4 py-2 text-ink"}>{heard}</p>}
              <div role="status" className="flex justify-center">
                {caption ? <p className="whitespace-pre-line">{caption}</p> :
                  voice.state === "thinking" ? <span className="animate-pulse text-muted">•••</span> :
                  !heard && <p className="text-center text-muted">{paused ? "Tap the mic to resume" : "Try “What’s spicy under ₹300?”"}</p>}
              </div>
            </div>
          </div>
          {choices.length > 0 && <ol aria-label="Food suggestions" className="mb-3 grid gap-2 sm:auto-cols-fr sm:grid-flow-col">
            {choices.map((d, i) => <li key={d.dish_id} className="serve flex items-start gap-3 rounded-2xl border border-line bg-card p-3 text-sm">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-soft text-xs font-semibold">{i + 1}</span>
              <div className="flex-1"><b>{d.name}</b><p className="text-muted">{d.restaurant} · {d.eta_minutes} min</p></div>
              <b>{rupees(d.price)}</b>
            </li>)}
          </ol>}
        </div>
        <div className="shrink-0 px-3 pb-2">
          <section className="glass relative mx-auto w-full max-w-2xl rounded-3xl px-4 py-3" aria-label="Voice cart">
            <div className="flex items-center gap-2 font-semibold">
              <span data-voice-bag>{placed ? <Check className="voice-check size-5 text-leaf" /> : <ShoppingBag className="size-5" />}</span>
              {placed ? "Order placed" : pending && step.toolName === "place_order" ? "Placing order…" : review ? "Confirm your order" : pending && step.toolName === "add_to_cart" ? "Adding to cart…" : "Your cart"}
              <span className="ml-auto">{rupees(total)}</span>
            </div>
            <div className="max-h-[22dvh] overflow-y-auto overscroll-contain">
            {cartError && !placed && <p role="alert">{cartError}</p>}
            {!items.length && <p className="mt-1 text-sm text-muted">Your cart is empty</p>}
            {items.map(i => <div key={i.dish_id} className="mt-2 flex gap-3 border-t border-line pt-2 text-sm">
              <span>{i.quantity}×</span><div className="min-w-0 flex-1 [overflow-wrap:anywhere]">{i.name}{i.cooking_note && <p className="text-muted">{i.cooking_note}</p>}</div>
              <span>{rupees(i.quantity * i.price)}</span>
            </div>)}
            {!placed && snapshot.warnings.map(w => <p key={w} className="mt-2 text-sm text-mango">{w}</p>)}
            {placed && <p className="mt-3 text-sm font-medium text-leaf">Arriving in about {Math.max(...receipt.map(o => o.eta_minutes))} minutes</p>}
            {preview && <p className="mt-3 text-sm text-muted">{preview.delivery_address} · {preview.cart.eta_minutes} min</p>}
            {review && <p className="mt-2 text-sm font-medium">{result?.error ? "Please confirm again to proceed." : "Say yes to order, or no to keep your cart."}</p>}
            </div>
          </section>
        </div>
        <footer className="flex justify-center gap-3 px-3 pt-1 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {!voice.isDemo && <button className="btn-quiet size-14 p-0" aria-label={paused ? "Resume microphone" : "Mute microphone"} onClick={paused ? voice.resume : voice.pause}>
            {paused ? <MicOff size={23} /> : <Mic size={23} />}
          </button>}
          <button className="btn-primary size-14 p-0" aria-label="End voice" onClick={onEnd}><X size={26} /></button>
        </footer>
      </div>
    </dialog>
  );
}
