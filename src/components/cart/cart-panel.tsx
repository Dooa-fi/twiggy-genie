"use client";

import { Minus, Plus, ShieldCheck, Trash2 } from "lucide-react";
import { useState } from "react";
import { api, errorText } from "@/lib/client";
import { rupees } from "@/lib/money";
import { deliveryLoad, deliveryUnits, MAX_QUANTITY, DELIVERY_LIMIT } from "@/lib/capacity";
import type { Cart } from "@/lib/cart";
import { allergenLabel, DIETS, FoodMark } from "@/components/ui/food-mark";
import type { Profile } from "@/components/account/profile-fields";
import { addedAt } from "@/components/group/group-view";
import { DishSearch } from "./dish-search";

type Props = {
  user: Profile;
  cart: Cart;
  onCart: (cart: Cart) => void;
  onCheckout: () => void;
  busy: boolean;
  refreshing: boolean;
};

export function CartPanel({ user, cart, onCart, onCheckout, busy, refreshing }: Props) {
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);

  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);

  async function change(dishId: string, quantity?: number, cooking_note?: string) {
    setEditing(true);
    try {
      onCart(await api<Cart>("/api/cart", "PATCH", { dish_id: dishId, quantity, cooking_note }));
      if (cooking_note !== undefined || quantity === 0) setDraft(null);
      setError("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setEditing(false);
    }
  }

  async function add(dishId: string) {
    setEditing(true);
    try {
      onCart(await api<Cart>("/api/cart", "POST", { dish_id: dishId }));
      setError("");
    } catch (e) {
      setError(errorText(e));
    } finally {
      setEditing(false);
    }
  }

  const control = (dishId: string, name: string) => {
    const quantity = cart.items.find((i) => i.dish_id === dishId)?.quantity ?? 0;
    if (!quantity) return <button className="btn-quiet" disabled={editing || busy} onClick={() => add(dishId)}>Add</button>;
    return (
      <span className="flex shrink-0 items-center">
        <button disabled={editing || busy} aria-label={`One less ${name}`} onClick={() => change(dishId, quantity - 1)}
          className="grid size-11 place-items-center rounded-lg hover:bg-soft disabled:opacity-40">{quantity === 1 ? <Trash2 aria-hidden className="size-4" /> : <Minus aria-hidden className="size-4" />}</button>
        <span key={quantity} className="cart-count w-6 text-center font-semibold tabular-nums">{quantity}</span>
        <button disabled={editing || busy} aria-label={`One more ${name}`} onClick={() => add(dishId)}
          className="grid size-11 place-items-center rounded-lg hover:bg-soft disabled:opacity-40"><Plus aria-hidden className="size-4" /></button>
      </span>
    );
  };

  return (
    <div aria-busy={refreshing || editing} className="flex min-h-full flex-col p-5 sm:p-6">
      {(refreshing || editing) && <div role="status" className="cart-progress"><span className="sr-only">Updating cart</span></div>}
      <h2 className="pr-10 text-2xl">{cart.items.length > 0 ? "Your cart" : "Your cart is empty"}</h2>
      <p className="mt-1 flex items-start gap-2 text-[15px] text-muted">
        <ShieldCheck aria-hidden className="mt-1 size-4 shrink-0" />
        {user.diet === "nonveg" ? "Every kind of food" : `${DIETS[user.diet].label} only`}{user.allergens.length > 0 && `, no ${user.allergens.map(allergenLabel).join(", no ")}`}
      </p>

      <DishSearch control={control} />
      {cart.items.length === 0 && <p className="mt-6 text-muted">Tell your agent what you feel like eating, or search above. It lands here.</p>}

      {cart.restaurants.map((place) => (
        <section key={place.restaurant_id} className="mt-5">
          <h3 className="flex items-baseline justify-between gap-3 text-lg">
            {place.name}
            <span className="shrink-0 text-[15px] font-normal text-muted">{place.eta_minutes} min</span>
          </h3>
          {deliveryLoad(cart.items, place.restaurant_id) >= 20 && <p className="text-sm text-muted">{DELIVERY_LIMIT}</p>}
          <ul className="mt-2 space-y-2.5">
            {cart.items.filter((item) => item.restaurant_id === place.restaurant_id).map((item) => (
              <li key={item.dish_id} className="serve rounded-2xl border border-line p-3.5">
                <div className="flex items-start gap-2.5">
                  <span className="mt-1.5"><FoodMark type={item.veg_type} /></span>
                  <p className="flex-1 leading-snug font-semibold">{item.name}</p>
                  <p className="tabular-nums">{rupees(item.line_total)}</p>
                </div>
                {draft?.id === item.dish_id ? (
                  <form className="mt-3" onSubmit={(event) => { event.preventDefault(); void change(item.dish_id, undefined, draft.text); }}>
                    <label className="text-sm font-medium">Cooking note
                      <textarea autoFocus rows={2} maxLength={200} value={draft.text}
                        onChange={(event) => setDraft({ id: item.dish_id, text: event.target.value })}
                        placeholder="Keep it mild, please" className="field mt-1 block w-full resize-none text-base" />
                    </label>
                    <div className="mt-2 flex justify-end gap-2 text-sm">
                      <button type="button" className="btn" disabled={editing} onClick={() => setDraft(null)}>Cancel</button>
                      <button className="btn-primary" disabled={busy || editing}>{!draft.text.trim() && item.cooking_note ? "Remove note" : "Save note"}</button>
                    </div>
                  </form>
                ) : (
                  <button type="button" disabled={busy || editing || !!draft} onClick={() => setDraft({ id: item.dish_id, text: item.cooking_note ?? "" })}
                    className="mt-1 block min-h-11 w-full text-left text-sm text-muted [overflow-wrap:anywhere] hover:text-ink">
                    {item.cooking_note && <span className="block text-ink">{item.cooking_note}</span>}
                    <span className="underline underline-offset-4">{item.cooking_note ? "Edit cooking note" : "+ Add cooking note"}</span>
                  </button>
                )}
                {item.added_by && <p className="mt-1 text-sm text-muted">Added by {item.added_by} · {addedAt(item.added_at)}</p>}
                {item.problem && <p className="mt-1 text-[15px] font-semibold text-tomato">{item.problem}</p>}
                <div className="mt-2 ml-5 flex items-center">
                  <button disabled={editing || busy} aria-label={item.quantity === 1 ? `Remove ${item.name}` : `One less ${item.name}`} onClick={() => change(item.dish_id, item.quantity - 1)}
                    className="grid size-11 place-items-center rounded-lg hover:bg-soft disabled:opacity-40">
                    {item.quantity === 1 ? <Trash2 aria-hidden className="size-4" /> : <Minus aria-hidden className="size-4" />}
                  </button>
                  <span key={item.quantity} className="cart-count w-7 text-center font-semibold tabular-nums">{item.quantity}</span>
                  <button disabled={editing || busy || Boolean(item.problem) || !place.is_open || deliveryLoad(cart.items, place.restaurant_id) + deliveryUnits(item.name) > MAX_QUANTITY} aria-label={`One more ${item.name}`} onClick={() => change(item.dish_id, item.quantity + 1)}
                    className="grid size-11 place-items-center rounded-lg hover:bg-soft disabled:opacity-40">
                    <Plus aria-hidden className="size-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <p role="alert" className="mt-3 font-semibold text-tomato empty:hidden">{error}</p>

      <div className="mt-auto pt-6">
        {cart.items.length > 0 && (
          <>
            {user.budget && <BudgetBar total={cart.total} budget={user.budget} />}
            <p className="mt-4 flex items-baseline justify-between text-2xl font-bold">
              Total <span className="tabular-nums">{rupees(cart.total)}</span>
            </p>
            <p className="text-[15px] text-muted">{cart.restaurants.length > 1 ? `${cart.restaurants.length} deliveries, all within ${cart.eta_minutes} minutes.` : `Arrives in about ${cart.eta_minutes} minutes.`} No extra fees.</p>
            <button onClick={onCheckout} disabled={busy || editing || !!draft || cart.items.some((i) => i.problem)} className="btn-primary mt-4 w-full">Review order</button>
          </>
        )}
      </div>
    </div>
  );
}

function BudgetBar({ total, budget }: { total: number; budget: number }) {
  const over = total > budget;
  return (
    <div>
      <div className="pixel-bar h-2.5 bg-line">
        <div className={`h-full transition-[width] ${over ? "bg-tomato" : "bg-leaf"}`} style={{ width: `${Math.min(100, (total / budget) * 100)}%` }} />
      </div>
      <p className="mt-1.5 text-[15px] text-muted">
        {over ? `${rupees(total - budget)} over your ${rupees(budget)} budget` : `${rupees(budget - total)} left of your ${rupees(budget)} budget`}
      </p>
    </div>
  );
}
