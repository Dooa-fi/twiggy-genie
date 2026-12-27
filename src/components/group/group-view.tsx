"use client";

import { Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { LoginDialog } from "@/components/account/login-dialog";
import { FoodMark } from "@/components/ui/food-mark";
import type { viewGroup } from "@/lib/group";
import { api, errorText } from "@/lib/client";
import { rupees } from "@/lib/money";

type Group = Awaited<ReturnType<typeof viewGroup>>;
type Cart = Group["cart"];

// A fixed zone and locale, so the server and the browser render the same text.
export const addedAt = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** A friend's view of a shared cart: search as you type, add, and watch the cart fill up. */
export function GroupView({ code, initial }: { code: string; initial: Group | null }) {
  const [group, setGroup] = useState(initial);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const path = `/api/group/${code}`;

  // Other friends are adding too. Keep the results the guest is looking at.
  useEffect(() => {
    if (!initial) return;
    const timer = setInterval(() => api<Group>(path).then((g) => setGroup((old) => old && { ...old, cart: g.cart, mine: g.mine })).catch(() => {}), 8000);
    return () => clearInterval(timer);
  }, [initial, path]);

  // Search while typing, once the guest pauses.
  useEffect(() => {
    if (!initial) return;
    const q = query.trim();
    if (q.length < 2) return;
    let live = true;
    const timer = setTimeout(() => api<Group>(`${path}?q=${encodeURIComponent(q)}`)
      .then((g) => { if (live) { setGroup(g); setError(""); } })
      .catch((e) => live && setError(errorText(e))), 300);
    return () => { live = false; clearTimeout(timer); };
  }, [initial, path, query]);

  if (!group) return <LoginDialog chosen={{}} onClose={() => {}} />;

  async function change(dishId: string, method: "POST" | "DELETE") {
    setBusy(true);
    try {
      await api<Cart>(path, method, { dish_id: dishId });
      const { cart, mine } = await api<Group>(path);
      setGroup((old) => old && { ...old, cart, mine });
      setError("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const results = query.trim().length >= 2 ? group.results : null;
  const stepper = (dishId: string, label: string) => {
    const quantity = group.cart.items.find((i) => i.dish_id === dishId)?.quantity ?? 0;
    if (!quantity) return <button className="btn-quiet" disabled={busy} onClick={() => change(dishId, "POST")}>Add</button>;
    const mine = group.mine.includes(dishId);
    return (
      <span className="flex items-center">
        <button disabled={busy || !mine} aria-label={`One less ${label}`} title={mine ? undefined : `Only ${group.host} or whoever added it can remove it`} onClick={() => change(dishId, "DELETE")}
          className="grid size-11 place-items-center rounded-lg hover:bg-soft disabled:opacity-40"><Minus aria-hidden className="size-4" /></button>
        <span key={quantity} className="cart-count w-7 text-center font-semibold tabular-nums">{quantity}</span>
        <button disabled={busy} aria-label={`One more ${label}`} onClick={() => change(dishId, "POST")}
          className="grid size-11 place-items-center rounded-lg hover:bg-soft disabled:opacity-40"><Plus aria-hidden className="size-4" /></button>
      </span>
    );
  };

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-3xl">{group.host}&rsquo;s group order</h1>
      <p className="mt-1 text-muted">{group.isHost ? "Friends with this link add here. You review and place the order from your cart." : <>Add what you&rsquo;d like. {group.host} reviews and places the order from {group.city}.</>}</p>

      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Paneer, dosa, biryani…" aria-label="Search dishes" type="search" className="field mt-6 w-full" />
      <p role="alert" className="mt-3 font-semibold text-tomato empty:hidden">{error}</p>

      <ul className="mt-4 space-y-2">
        {results?.restaurants.flatMap((r) => r.matching_dishes.map((d) => (
          <li key={d.dish_id} className="flex items-center gap-3 rounded-2xl border border-line p-3">
            <FoodMark type={d.veg_type} />
            <p className="flex-1 leading-snug"><span className="font-semibold">{d.name}</span><span className="block text-sm text-muted">{r.name} · {d.eta_minutes} min</span></p>
            <span className="tabular-nums">{rupees(d.price)}</span>
            {stepper(d.dish_id, d.name)}
          </li>
        )))}
        {results?.total_restaurants === 0 && <li className="text-muted">Nothing safe for your group matches that.</li>}
      </ul>

      <h2 className="mt-10 text-xl">In the cart</h2>
      {group.cart.items.length === 0 && <p className="mt-2 text-muted">Nothing yet. Be the first.</p>}
      <ul className="mt-2 divide-y divide-line">
        {group.cart.items.map((i) => (
          <li key={i.dish_id} className="flex items-center gap-3 py-2">
            <p className="flex-1 leading-snug">{i.name}<span className="block text-sm text-muted">Added by {i.added_by ?? group.host} · {addedAt(i.added_at)}</span></p>
            <span className="tabular-nums">{rupees(i.line_total)}</span>
            {stepper(i.dish_id, i.name)}
          </li>
        ))}
      </ul>
      {group.cart.items.length > 0 && <p className="mt-3 flex justify-between text-lg font-bold">Total <span className="tabular-nums">{rupees(group.cart.total)}</span></p>}
    </main>
  );
}
