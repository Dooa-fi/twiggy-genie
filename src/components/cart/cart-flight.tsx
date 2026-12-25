"use client";

import type { AgentMessage } from "@/agent/types";
import type { Cart } from "@/lib/cart";
import { ShoppingBag } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { readToolResult } from "../chat/tool-results";

/** Animate successful adds and receipts only. Measure both endpoints after the cart opens. */
export function CartFlight({ message, voice = false }: { message?: AgentMessage; voice?: boolean }) {
  const label = useRef<HTMLDivElement>(null);
  const tool = message?.parts.findLast(p => p.type === "dynamic-tool" &&
    (p.toolName === "add_to_cart" || p.toolName === "place_order") && readToolResult(p).data);
  const call = tool?.type === "dynamic-tool" ? tool : undefined;
  const placed = call?.toolName === "place_order";
  const result = call && readToolResult(call).data;
  const items: Cart["items"] = result?.items ?? [];
  const dish = placed ? items[0] : items.find(i => i.dish_id === (call?.input as { dish_id: string }).dish_id);
  const id = call?.toolCallId;

  useLayoutEffect(() => {
    const chip = label.current;
    if (!chip || !id || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const target = document.querySelector(voice ? "[data-voice-bag]" : "#cart-toggle");
    if (!target) return;
    const frame = requestAnimationFrame(() => {
      const bag = target.getBoundingClientRect();
      const area = chip.closest("dialog")?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
      const x = area.left + area.width / 2;
      const avatar = chip.closest("dialog")?.querySelector(".voice-mascot")?.getBoundingClientRect();
      const y = avatar?.height
        ? Math.max(area.top + 76, avatar.top + avatar.height / 2)
        : area.top + area.height * .55;
      const dx = bag.left + bag.width / 2 - x;
      const dy = bag.top + bag.height / 2 - y;
      chip.style.left = x + "px";
      chip.style.top = y + "px";
      chip.animate([
        { opacity: 0, transform: "translate(-50%, -20%) scale(.75)" },
        { offset: .08, opacity: 1, transform: "translate(-50%, -50%) scale(1)" },
        { offset: .51, opacity: 1, transform: "translate(-50%, -50%) scale(1)" },
        { offset: .76, opacity: 1, transform: `translate(-50%, -50%) translate(${dx * .38}px, ${dy * .64}px) scale(.85)` },
        { offset: .96, opacity: 1, transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(.18)` },
        { opacity: 0, transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(.05)` },
      ], { duration: 1600, easing: "linear" });
      target.animate([{ transform: "scale(1)" }, { transform: "scale(1.28)" }, { transform: "scale(1)" }], { delay: 1280, duration: 420 });
    });
    return () => cancelAnimationFrame(frame);
  }, [id, voice]);

  if (!dish) return null;
  return <div ref={label} aria-hidden className="pointer-events-none fixed z-50 flex max-w-[78vw] items-center gap-3 rounded-2xl bg-ink px-5 py-3 text-paper opacity-0 shadow-xl">
    <ShoppingBag className="size-6 shrink-0" />
    <div className="min-w-0"><div className="text-xs opacity-75">{placed ? "Order confirmed" : "Added to cart"}</div>
      <div className="truncate font-semibold">{dish.name}{items.length > 1 && placed ? " + more" : ""}</div></div>
  </div>;
}
