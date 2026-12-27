"use client";

import type { DynamicToolUIPart } from "ai";
import Markdown from "react-markdown";
import type { AgentMessage } from "@/agent/types";
import type { Cart } from "@/lib/cart";
import type { Order } from "@/lib/orders";
import { AgentSteps } from "./agent-steps";
import { PicksCard } from "./picks-card";
import { AskAgainCard, PreviewCard } from "./preview-card";
import { readToolResult } from "./tool-results";
import { TrackingCard } from "./tracking-card";

export function textOf(message: AgentMessage): string {
  return message.parts.map((part) => (part.type === "text" ? part.text : "")).join("\n").trim().replace(/^[{}[\]"\s]+$/, "");
}

type Props = { cart: Cart; message: AgentMessage; latest: boolean; busy: boolean; /** A reply is streaming, not just a call open. */ streaming: boolean; onSend: (text: string) => void; onYes: () => void; onChange: () => void };

/** One turn of the conversation. A reply shows its steps, then its words, then a card to act on. */
export function Message({ cart, message, latest, busy, streaming, onSend, onYes, onChange }: Props) {
  if (message.role === "user") {
    return <p className="serve ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-md bg-ink px-4.5 py-2.5 whitespace-pre-wrap text-paper">{textOf(message)}</p>;
  }

  const tools = message.parts.filter((part): part is DynamicToolUIPart => part.type === "dynamic-tool");
  /** The newest successful result of a tool in this reply. */
  const result = (name: string) => {
    const part = tools.findLast((p) => p.toolName === name && readToolResult(p).data);
    return part && readToolResult(part).data;
  };
  const askAgain = tools.map((p) => readToolResult(p).error).findLast((e) => e?.code === "ASK_AGAIN");
  const preview = result("preview_order");
  const placed = result("place_order");
  const tracked = result("track_order");
  const picks = result("search_restaurants")?.picks;
  const orders: Order[] = placed ? [placed, ...placed.other_orders] : tracked ? [tracked] : [];

  const active = latest && !busy;
  const snapshot: Cart | undefined = preview?.cart;
  const current = snapshot && snapshot.items.length === cart.items.length && snapshot.items.every((line) =>
    cart.items.some((item) => item.dish_id === line.dish_id && item.quantity === line.quantity &&
      item.price === line.price && (item.cooking_note ?? null) === (line.cooking_note ?? null)));

  return (
    <article className="space-y-3.5">
      <AgentSteps message={message} working={latest && streaming} latest={latest} />
      {textOf(message) && <div className="reply max-w-[62ch] text-lg leading-relaxed"><Markdown disallowedElements={["img"]}>{textOf(message)}</Markdown></div>}
      {preview && !placed && <PreviewCard preview={preview} active={active && !!current} onYes={onYes} onChange={onChange} />}
      {active && snapshot && !current && !placed && (
        <button className="btn-quiet" onClick={() => onSend("Show me the updated order preview")}>Review updated cart</button>
      )}
      {askAgain && !placed && <AskAgainCard message={askAgain.message} total={askAgain.total!} active={active} onYes={onYes} onChange={onChange} />}
      {/* Other options only help while there is still a choice to make. */}
      {picks && active && !placed && (
        <PicksCard picks={picks} active={active} chosen={preview?.cart.items.map((i: { dish_id: string }) => i.dish_id) ?? []} onPick={onSend} />
      )}
      {orders.map((order) => <TrackingCard key={order.order_id} initial={order} />)}
    </article>
  );
}
