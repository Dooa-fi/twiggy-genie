import type { getUsual } from "@/lib/orders";
import { mealTime } from "./prompt";

export type Suggestion = { icon: "usual" | "meal" | "spicy" | "surprise"; label: string; /** What is sent when it is tapped. */ message: string };

const BY_MEAL: Record<ReturnType<typeof mealTime>, [label: string, message: string]> = {
  breakfast: ["Light breakfast", "Something light for breakfast under ₹250"],
  lunch: ["Filling lunch", "A filling lunch under ₹300"],
  "evening snack": ["Evening snack", "A crunchy evening snack in 25 minutes"],
  dinner: ["Dinner for two", "Dinner for two, best rated"],
  "late night": ["Midnight craving", "The fastest comforting thing you can get me"],
};

/** Starter messages, led by the user's usual when they have one. The meal one follows the time of day. */
export function suggestionsFor(usual?: Awaited<ReturnType<typeof getUsual>>, now = new Date()): Suggestion[] {
  const [label, message] = BY_MEAL[mealTime(now)];
  return [
    ...(usual ? [{ icon: "usual" as const, label: "My usual", message: `My usual ${usual.name} from ${usual.restaurant}` }] : []),
    { icon: "meal", label, message },
    { icon: "spicy", label: "Something spicy", message: "Something spicy under ₹300 in 30 minutes" },
    { icon: "surprise", label: "Surprise me", message: "Surprise me with your best rated dish" },
  ];
}
