"use client";

import { useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { errorText } from "@/lib/client";
import { DeliveryFields, FoodFields, readDelivery, readFood, type DeliveryChoices, type FoodChoices } from "./profile-fields";

export type ProfileChanges = Partial<FoodChoices & DeliveryChoices>;
type Props = { part: "food" | "delivery"; saved: ProfileChanges; onSave: (changes: ProfileChanges) => Promise<void>; onClose: () => void };

const TEXT = {
  food: { title: "Food preferences", about: "Your agent follows these on every order." },
  delivery: { title: "Deliver to", about: "Delivery times are worked out from here." },
};

/** Opened from the location button or the Preferences button. */
export function ProfileDialog({ part, saved, onSave, onClose }: Props) {
  const [error, setError] = useState("");

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await onSave(part === "food" ? readFood(form) : readDelivery(form)).then(onClose, (e) => setError(errorText(e)));
  }

  return (
    <Dialog {...TEXT[part]} onClose={onClose}>
      <form onSubmit={onSubmit} className="mt-5 space-y-5">
        {part === "food" ? <FoodFields saved={saved} /> : <DeliveryFields saved={saved} />}
        <p role="alert" className="font-semibold text-tomato empty:hidden">{error}</p>
        <button className="btn-primary w-full">Save</button>
      </form>
    </Dialog>
  );
}
