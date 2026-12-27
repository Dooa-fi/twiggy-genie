"use client";

import { useEffect, useRef, useState } from "react";
import { rupees } from "@/lib/money";
import { SHADE_FROM, type Day } from "@/lib/order-calendar";
import type { Order } from "@/lib/orders";
import { TrackingCard } from "@/components/chat/tracking-card";

const STATUS_TEXT: Record<Order["status"], string> = {
  PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Being prepared", OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered", CANCELLED: "Cancelled",
};
const SHADES = ["bg-order-0", "bg-order-1", "bg-order-2", "bg-order-3", "bg-order-4"];
const LATEST = 5;

const dayText = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", ...options }).format(new Date(date));
const placedAt = (iso: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(iso));
const plural = (n: number) => `${n} ${n === 1 ? "order" : "orders"}`;

/** Past orders as a year of squares: the more a day's food cost, the stronger its colour. */
export function OrderHistory({ weeks, orders }: { weeks: Day[][]; orders: Order[] }) {
  const [picked, setPicked] = useState<Day | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { scroller.current!.scrollLeft = scroller.current!.scrollWidth; }, []); // a phone starts at today

  const days = weeks.flat();
  const count = days.reduce((sum, day) => sum + day.orders.length, 0);
  const spent = days.reduce((sum, day) => sum + day.spent, 0);
  const shown = picked?.orders ?? orders.slice(0, LATEST);

  return (
    <section>
      <h1 className="text-4xl">Your orders</h1>
      <p className="mt-1 text-muted">{count > 0 ? `${plural(count)} in the last year, ${rupees(spent)} in total. Pick a day to see what you had.` : "Every order you place fills in a square."}</p>

      {/* Squares grow to fill the card, between 9 and 14 px, so most screens see the whole year without scrolling. */}
      <div className="mt-5 [container-type:inline-size] rounded-2xl border border-line bg-card p-4">
        <div ref={scroller} className="overflow-x-auto pb-1" style={{ "--cell": `clamp(9px, calc((100cqw - 36px) / ${weeks.length} - 3px), 14px)` } as React.CSSProperties}>
          <div className="flex w-max gap-[3px]">
            <div aria-hidden className="mr-1.5 grid grid-rows-[18px_repeat(7,var(--cell))] gap-[3px] text-xs leading-[var(--cell)] text-muted">
              {["", "", "Mon", "", "Wed", "", "Fri", ""].map((name, i) => <span key={i}>{name}</span>)}
            </div>
            {weeks.map((week, i) => {
              const month = week[0].date.slice(0, 7);
              const newMonth = i > 0 && weeks[i - 1][0].date.slice(0, 7) !== month;
              return (
                <div key={week[0].date} className="grid w-[var(--cell)] grid-rows-[18px_repeat(7,var(--cell))] gap-[3px]">
                  <span aria-hidden className="w-0 text-xs leading-[18px] whitespace-nowrap text-muted">{newMonth && dayText(week[0].date, { month: "short" })}</span>
                  {week.map((day) => {
                    const label = `${dayText(day.date, { weekday: "short", day: "numeric", month: "long", year: "numeric" })}: ${day.orders.length > 0 ? `${plural(day.orders.length)}, ${rupees(day.spent)}` : "no orders"}`;
                    return day.orders.length > 0
                      ? <button key={day.date} type="button" title={label} aria-label={label} aria-pressed={picked?.date === day.date} onClick={() => setPicked(picked?.date === day.date ? null : day)}
                          className={`size-[var(--cell)] rounded-[3px] hover:ring-2 hover:ring-ink/50 aria-pressed:ring-2 aria-pressed:ring-ink ${SHADES[day.shade]}`} />
                      : <span key={day.date} title={label} className={`size-[var(--cell)] rounded-[3px] ${SHADES[0]}`} />;
                  })}
                </div>
              );
            })}
          </div>
        </div>
        <p className="mt-2 flex items-center justify-end gap-[3px] text-xs text-muted">
          <span className="mr-1">Smaller</span>
          {SHADES.slice(1).map((shade, i) => <span key={shade} title={`From ${rupees(SHADE_FROM[i])}`} className={`size-[13px] rounded-[3px] ${shade}`} />)}
          <span className="ml-1">Bigger</span>
        </p>
      </div>

      {shown.length > 0 && (
        <>
          <h2 className="mt-6 text-xl" aria-live="polite">{picked ? dayText(picked.date, { weekday: "long", day: "numeric", month: "long" }) : "Latest"}</h2>
          <ul className="mt-1 max-w-3xl divide-y divide-line">
            {shown.map((order) => (
              <li key={order.order_id}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none justify-between gap-4 py-3 hover:bg-soft/60">
                    <div className="min-w-0">
                      <p className="font-semibold">{order.restaurant.name}</p>
                      <p className="text-[15px] text-muted">{order.items.map((i) => `${i.quantity} x ${i.name}${i.cooking_note ? ` (Cooking note: ${i.cooking_note})` : ""}`).join(", ")}</p>
                      <p className="mt-0.5 text-sm text-muted tabular-nums">{placedAt(order.placed_at)} · <span className="font-mono">{order.order_id}</span></p>
                    </div>
                    <p className="shrink-0 text-right">
                      <span className="tabular-nums">{rupees(order.total)}</span>
                      <span className="block text-[15px] text-muted">{STATUS_TEXT[order.status]}</span>
                      <span className="block text-sm text-muted underline underline-offset-4 group-open:hidden">Details</span>
                    </p>
                  </summary>
                  <div className="pb-4"><TrackingCard initial={order} /></div>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
