"use client";

import { Search } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { FoodMark } from "@/components/ui/food-mark";
import { api, errorText } from "@/lib/client";
import { rupees } from "@/lib/money";
import type { searchRestaurants } from "@/lib/search";

type Results = Awaited<ReturnType<typeof searchRestaurants>>;

/** Find and add food by hand, without spending a model call. The server applies the user's diet and allergies. */
export function DishSearch({ control }: { control: (dishId: string, name: string) => ReactNode }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState("");
  const q = query.trim();

  useEffect(() => {
    if (q.length < 2) return;
    let live = true;
    const timer = setTimeout(() => api<Results>(`/api/restaurants?limit=6&query=${encodeURIComponent(q)}`)
      .then((r) => { if (live) { setResults(r); setError(""); } })
      .catch((e) => live && setError(errorText(e))), 300);
    return () => { live = false; clearTimeout(timer); };
  }, [q]);

  const shown = q.length >= 2 ? results : null;
  return (
    <div className="mt-4">
      <label className="field flex items-center gap-2 focus-within:border-ink">
        <Search aria-hidden className="size-4 shrink-0 text-muted" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} type="search" placeholder="Search and add without chat" aria-label="Search dishes" className="min-w-0 flex-1 bg-transparent outline-none" />
      </label>
      <p role="alert" className="mt-2 text-sm font-semibold text-tomato empty:hidden">{error}</p>
      {shown && (
        <ul className="mt-2 divide-y divide-line">
          {shown.restaurants.flatMap((r) => r.matching_dishes.slice(0, 3).map((d) => (
            <li key={d.dish_id} className="flex items-center gap-2 py-1.5">
              <FoodMark type={d.veg_type} />
              <p className="min-w-0 flex-1 leading-snug"><span className="font-semibold">{d.name}</span><span className="block text-sm text-muted">{r.name} · {rupees(d.price)} · {d.eta_minutes} min</span></p>
              {control(d.dish_id, d.name)}
            </li>
          )))}
          {shown.total_restaurants === 0 && <li className="py-2 text-muted">Nothing safe for you matches that.</li>}
        </ul>
      )}
    </div>
  );
}
