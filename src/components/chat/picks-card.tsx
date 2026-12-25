"use client";

import { Star } from "lucide-react";
import { rupees } from "@/lib/money";
import type { searchRestaurants } from "@/lib/search";

type Picks = NonNullable<Awaited<ReturnType<typeof searchRestaurants>>["picks"]>;
const LABELS: Record<keyof Picks, string> = { nearest: "Nearest", fastest: "Fastest", best_rated: "Best rated", cheapest: "Cheapest" };

type Props = { picks: Picks; chosen: string[]; active: boolean; onPick: (text: string) => void };

/** The other good answers to the same request, so changing your mind is one tap. */
export function PicksCard({ picks, chosen, active, onPick }: Props) {
  // The same dish often wins twice, so join its labels instead of repeating it.
  const options = new Map<string, { labels: string[]; pick: Picks["nearest"] }>();
  for (const [priority, pick] of Object.entries(picks) as [keyof Picks, Picks["nearest"]][]) {
    if (chosen.includes(pick.dish_id)) continue;
    const option = options.get(pick.dish_id) ?? { labels: [], pick };
    option.labels.push(LABELS[priority]);
    options.set(pick.dish_id, option);
  }
  if (options.size === 0) return null;

  return (
    <section aria-label="Other options">
      <h3 className="text-[15px] text-muted">{chosen.length > 0 ? "Or go another way" : "Good options"}</h3>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {[...options.values()].map(({ labels, pick }) => (
          <li key={pick.dish_id}>
            <button disabled={!active} onClick={() => onPick(`Get me the ${pick.dish} from ${pick.restaurant}${chosen.length > 0 ? " instead" : ""}`)}
              className="flex h-full w-full flex-col rounded-2xl border border-line bg-card p-3.5 text-left leading-snug transition enabled:hover:border-leaf disabled:cursor-default">
              <span className="text-[15px] font-semibold text-leaf">{labels.map((label, i) => (i === 0 ? label : label.toLowerCase())).join(" and ")}</span>
              <span className="mt-0.5 font-semibold">{pick.dish}</span>
              <span className="text-[15px] text-muted">{pick.restaurant}</span>
              <span className="mt-auto flex flex-wrap items-center gap-x-3 pt-1.5 text-[15px] tabular-nums">
                <b>{rupees(pick.price)}</b>
                <span>{pick.eta_minutes} min</span>
                <span>{pick.distance_km} km</span>
                <span className="inline-flex items-center gap-1"><Star aria-label="Dish rating" className="size-3.5 fill-mango text-mango" />{pick.dish_rating}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
