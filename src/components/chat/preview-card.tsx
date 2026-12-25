"use client";

import { MapPin, Timer } from "lucide-react";
import type { previewOrder } from "@/lib/orders";
import { rupees } from "@/lib/money";
import { FoodMark } from "@/components/ui/food-mark";

type Preview = Awaited<ReturnType<typeof previewOrder>>;
type Actions = { active: boolean; onYes: () => void; onChange: () => void };

/** The order as the user will confirm it. Buttons show only while this preview is still current. */
export function PreviewCard({ preview, active, onYes, onChange }: Actions & { preview: Preview }) {
  const { cart } = preview;
  // The card already shows the budget reason and the separate deliveries in its own way.
  const warnings = cart.warnings.filter((w) => !/budget|separate/.test(w));
  return (
    <section aria-label="Order preview" className="overflow-hidden rounded-2xl border border-line bg-card">
      <div className="px-5 pt-4">
        {cart.restaurants.map((place) => (
          <div key={place.restaurant_id} className="not-first:mt-5">
            <h3 className="text-xl">{place.name}</h3>
            {cart.restaurants.length > 1 && <p className="text-[15px] text-muted">Arrives in about {place.eta_minutes} minutes</p>}
            <ul className="mt-2 space-y-2">
              {cart.items.filter((item) => item.restaurant_id === place.restaurant_id).map((item) => (
                <li key={item.dish_id} className="flex items-start gap-2.5">
                  <span className="mt-1.5"><FoodMark type={item.veg_type} /></span>
                  <span className="flex-1">{item.quantity} x {item.name}
                    {item.cooking_note && <span className="mt-1 block text-sm text-muted">Cooking note · {item.cooking_note}</span>}
                  </span>
                  <span className="tabular-nums">{rupees(item.line_total)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="mt-3 flex items-baseline justify-between border-t border-line pt-3 text-xl font-bold">
          Total <span className="tabular-nums">{rupees(cart.total)}</span>
        </p>
      </div>
      <div className="space-y-1 px-5 pt-3 pb-4 text-[15px] text-muted">
        <p className="flex items-center gap-2"><Timer aria-hidden className="size-4 shrink-0" />{cart.restaurants.length > 1 ? `Everything arrives within ${cart.eta_minutes} minutes` : `About ${cart.eta_minutes} minutes`}</p>
        <p className="flex items-start gap-2"><MapPin aria-hidden className="mt-1 size-4 shrink-0" />{preview.delivery_address}</p>
        {[...preview.second_confirmation_reasons, ...warnings].map((note) => (
          <p key={note} className="font-semibold text-tomato">{note}</p>
        ))}
      </div>
      {active && <ConfirmButtons label={`Place order for ${rupees(cart.total)}`} onYes={onYes} onChange={onChange} />}
    </section>
  );
}

/** Shown when the server refuses the first yes because the order is large or over budget. */
export function AskAgainCard({ message, total, active, onYes, onChange }: Actions & { message: string; total: number }) {
  const reason = message.replace("Not placed yet. ", "").split(" Ask the user")[0];
  return (
    <section aria-label="Second confirmation" className="overflow-hidden rounded-2xl border-2 border-tomato bg-card">
      <div className="px-5 py-4">
        <h3 className="text-xl">Please check once more</h3>
        <p className="mt-1">{reason} Nothing has been ordered yet.</p>
      </div>
      {active && <ConfirmButtons label={`Yes, order for ${rupees(total)}`} onYes={onYes} onChange={onChange} />}
    </section>
  );
}

function ConfirmButtons({ label, onYes, onChange }: { label: string; onYes: () => void; onChange: () => void }) {
  return (
    <div className="flex flex-wrap gap-2 border-t border-line bg-paper p-3">
      <button onClick={onYes} className="btn-primary flex-1">{label}</button>
      <button onClick={onChange} className="btn-quiet">Change something</button>
    </div>
  );
}
