"use client";

import { useState } from "react";
import { allergenLabel, DIETS, FoodMark } from "@/components/ui/food-mark";
import { CITIES, CITY_NAMES, type City } from "@/lib/geo";
import { KNOWN_ALLERGENS } from "@/lib/guardrails";
import type { publicProfile } from "@/lib/profile";

export type Profile = ReturnType<typeof publicProfile>;
export type FoodChoices = Pick<Profile, "diet" | "allergens" | "budget">;
export type DeliveryChoices = Pick<Profile, "city" | "area" | "address">;

const known: readonly string[] = KNOWN_ALLERGENS;

export function readFood(form: FormData): FoodChoices {
  const others = String(form.get("other_allergens")).split(",").map((a) => a.trim()).filter(Boolean);
  return {
    diet: form.get("diet") as Profile["diet"],
    allergens: [...form.getAll("allergens").map(String), ...others],
    budget: Number(form.get("budget")) || null,
  };
}

export const readDelivery = (form: FormData): DeliveryChoices =>
  ({ city: String(form.get("city")), area: String(form.get("area")), address: String(form.get("address")) });

/** Diet, allergies and budget. Used at sign-up and by the Preferences button. */
export function FoodFields({ saved }: { saved: Partial<FoodChoices> }) {
  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="font-semibold">I eat</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {Object.entries(DIETS).map(([value, { label, about, mark }]) => (
            <label key={value} className="choice items-start">
              <input type="radio" name="diet" value={value} defaultChecked={(saved.diet ?? "veg") === value} className="sr-only" />
              <span className="mt-1"><FoodMark type={mark} /></span>
              <span className="leading-tight font-semibold">{label}<span className="mt-0.5 block text-[15px] font-normal text-muted">{about}</span></span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="font-semibold">Never add food with</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {KNOWN_ALLERGENS.map((allergen) => (
            <label key={allergen} className="choice choice-avoid py-1.5">
              <input type="checkbox" name="allergens" value={allergen} defaultChecked={saved.allergens?.includes(allergen)} className="sr-only" />
              {allergenLabel(allergen)}
            </label>
          ))}
        </div>
        <label className="mt-3 block">
          <span className="text-[15px] text-muted">Anything else, separated by commas</span>
          <input name="other_allergens" defaultValue={saved.allergens?.filter((a) => !known.includes(a)).join(", ")} className="field mt-1" />
        </label>
      </fieldset>

      <label className="block">
        <span className="font-semibold">Usual budget per order, in ₹</span>
        <input name="budget" type="number" inputMode="numeric" min={1} max={100000} defaultValue={saved.budget ?? ""} placeholder="No limit" className="field mt-1" />
        <span className="text-[15px] text-muted">We ask twice before going over it.</span>
      </label>
    </div>
  );
}

/** Where the food goes. Used at sign-up and by the location button. */
export function DeliveryFields({ saved }: { saved: Partial<DeliveryChoices> }) {
  const [city, setCity] = useState<City>((saved.city as City) ?? "Bengaluru");
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="font-semibold">City</span>
          <select name="city" value={city} onChange={(e) => setCity(e.target.value as City)} className="field mt-1">
            {CITY_NAMES.map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label className="block">
          <span className="font-semibold">Area</span>
          <select name="area" key={city} defaultValue={saved.city === city ? saved.area : undefined} className="field mt-1">
            {Object.keys(CITIES[city]).map((name) => <option key={name}>{name}</option>)}
          </select>
        </label>
      </div>
      <label className="block">
        <span className="font-semibold">Flat and street</span>
        <input name="address" required minLength={3} maxLength={200} autoComplete="street-address" defaultValue={saved.address} className="field mt-1" />
      </label>
    </div>
  );
}
