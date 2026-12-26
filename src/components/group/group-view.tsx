"use client";

import { useEffect, useState } from "react";
import { LoginDialog } from "@/components/account/login-dialog";
import { FoodMark } from "@/components/ui/food-mark";
import type { viewGroup } from "@/lib/group";
import { api, errorText } from "@/lib/client";
import { rupees } from "@/lib/money";

type Group = Awaited<ReturnType<typeof viewGroup>>;

/** A friend's view of a shared cart: search, add, and watch the cart fill up. */
export function GroupView({ code, initial }: { code: string; initial: Group | null }) {
  const [group, setGroup] = useState(initial);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/api/group/${code}`;

  // Other friends are adding too.
  useEffect(() => {
    if (!initial) return;
    const timer = setInterval(() => api<Group>(path).then((g) => setGroup((old) => old && { ...old, cart: g.cart })).catch(() => {}), 8000);
    return () => clearInterval(timer);
  }, [initial, path]);

  if (!group) return <LoginDialog chosen={{}} onClose={() => {}} />;

  async function run(work: () => Promise<void>) {
    setBusy(true);
    try { await work(); setError(""); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  }
  const search = () => run(async () => setGroup(await api<Group>(`${path}?q=${encodeURIComponent(query)}`)));
  const add = (dishId: string) => run(async () => {
    const cart = await api<Group["cart"]>(path, "POST", { dish_id: dishId });
    setGroup((old) => old && { ...old, cart });
  });

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-3xl">{group.host}&rsquo;s group order</h1>
      <p className="mt-1 text-muted">Add what you&rsquo;d like. {group.host} reviews and places the order from {group.city}.</p>

      <form className="mt-6 flex gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Paneer, dosa, biryani…" aria-label="Search dishes" className="field flex-1" />
        <button className="btn-primary" disabled={busy || !query.trim()}>Search</button>
      </form>
      <p role="alert" className="mt-3 font-semibold text-tomato empty:hidden">{error}</p>

      <ul className="mt-4 space-y-2">
        {group.results?.restaurants.flatMap((r) => r.matching_dishes.map((d) => (
          <li key={d.dish_id} className="flex items-center gap-3 rounded-2xl border border-line p-3">
            <FoodMark type={d.veg_type} />
            <p className="flex-1 leading-snug"><span className="font-semibold">{d.name}</span><span className="block text-sm text-muted">{r.name} · {d.eta_minutes} min</span></p>
            <span className="tabular-nums">{rupees(d.price)}</span>
            <button className="btn" disabled={busy} onClick={() => add(d.dish_id)}>Add</button>
          </li>
        )))}
        {group.results?.total_restaurants === 0 && <li className="text-muted">Nothing safe for your group matches that.</li>}
      </ul>

      <h2 className="mt-10 text-xl">In the cart</h2>
      {group.cart.items.length === 0 && <p className="mt-2 text-muted">Nothing yet. Be the first.</p>}
      <ul className="mt-2 space-y-1">
        {group.cart.items.map((i) => (
          <li key={i.dish_id} className="flex justify-between gap-3"><span>{i.quantity} × {i.name}</span><span className="tabular-nums">{rupees(i.line_total)}</span></li>
        ))}
      </ul>
      {group.cart.items.length > 0 && <p className="mt-3 flex justify-between text-lg font-bold">Total <span className="tabular-nums">{rupees(group.cart.total)}</span></p>}
    </main>
  );
}
