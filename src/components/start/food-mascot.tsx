"use client";

import { useEffect, useState } from "react";

/** One row each in public/foods.png, top to bottom. All vegetarian, because we greet everyone before we know what they eat. */
const FOODS = ["Ramen", "Samosa", "Burger", "Pizza", "Masala chai", "Momos", "Ice cream", "Dosa"];
const CHANGE_EVERY_MS = 9000;
/** Render the ramen on the server as well. Reduced motion keeps the tap control. */
export function FoodMascot() {
  const [food, setFood] = useState(0);
  const [manual, setManual] = useState(false);
  const next = () => setFood((index) => (index + 1) % FOODS.length);

  useEffect(() => {
    if (manual || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(next, CHANGE_EVERY_MS);
    return () => clearInterval(timer);
  }, [manual]);

  return (
    <button type="button" onClick={() => { setManual(true); next(); }} title="Show another dish"
      aria-label={`${FOODS[food]}. Show another dish`} className="mascot">
      <span key={food} className="mascot-food" style={{ "--row": food } as React.CSSProperties} />
    </button>
  );
}
