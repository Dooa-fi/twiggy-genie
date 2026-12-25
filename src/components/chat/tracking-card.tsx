"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/lib/client";
import { rupees } from "@/lib/money";
import type { Order } from "@/lib/orders";

const STEPS = [
  { status: "PLACED", label: "Order placed" },
  { status: "ACCEPTED", label: "Restaurant accepted it" },
  { status: "PREPARING", label: "Food is being prepared" },
  { status: "OUT_FOR_DELIVERY", label: "On the way to you" },
  { status: "DELIVERED", label: "Delivered. Enjoy your meal!" },
];
const isDone = (order: Order) => order.status === "DELIVERED" || order.status === "CANCELLED";

/** Follows an order over Server-Sent Events, so the chat updates without asking. */
export function TrackingCard({ initial }: { initial: Order }) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState("");
  const done = isDone(order);

  useEffect(() => {
    if (done) return;
    const events = new EventSource(`/api/orders/${initial.order_id}/events`);
    events.onmessage = (event) => setOrder(JSON.parse(event.data));
    return () => events.close();
  }, [initial.order_id, done]);

  async function cancel() {
    try {
      setOrder(await api<Order>(`/api/orders/${order.order_id}/cancel`, "POST"));
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }

  const current = STEPS.findIndex((step) => step.status === order.status);
  return (
    <section aria-label="Order tracking" className="rounded-2xl border border-line bg-card px-5 py-4">
      <h3 aria-live="polite" className="text-xl">{order.status === "CANCELLED" ? "Order cancelled" : STEPS[current].label}</h3>
      <p className="text-[15px] text-muted">
        {order.items.map((i) => `${i.quantity} x ${i.name}${i.cooking_note ? ` (Cooking note: ${i.cooking_note})` : ""}`).join(", ")} from {order.restaurant.name}, {rupees(order.total)}
      </p>
      {order.status !== "CANCELLED" && (
        <ol className="mt-4 flex gap-1.5">
          {STEPS.map((step, i) => (
            <li key={step.status} aria-current={i === current ? "step" : undefined}
              className={`h-2.5 flex-1 transition-colors duration-500 ${i <= current ? "bg-leaf" : "bg-line"}`}>
              <span className="sr-only">{step.label}{i <= current ? ", done" : ""}</span>
            </li>
          ))}
        </ol>
      )}
      {!done && <p className="mt-3 text-[15px] text-muted">Estimated delivery time is {order.eta_minutes} minutes. This demo runs faster than real life.</p>}
      {order.can_cancel && <button onClick={cancel} className="btn-quiet mt-3">Cancel order</button>}
      <p role="alert" className="mt-2 font-semibold text-tomato empty:hidden">{error}</p>
    </section>
  );
}
