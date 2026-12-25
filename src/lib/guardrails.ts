import type { Diet, Dish } from "@/db/schema";
import { rupees } from "./money";

/**
 * The safety rules. Pure functions with no database and no LLM, so they are easy to test
 * and cannot be talked out of a decision. Every path that adds or orders food calls them.
 */

export const KNOWN_ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"] as const;
const ASK_AGAIN_ABOVE = 2000;

const ALLERGEN_ALIASES: Record<string, string[]> = {
  peanuts: ["peanut"], groundnut: ["peanut"], groundnuts: ["peanut"], moongfali: ["peanut"],
  nut: ["peanut", "tree_nut"], nuts: ["peanut", "tree_nut"],
  "tree nut": ["tree_nut"], "tree nuts": ["tree_nut"], "tree-nut": ["tree_nut"], "tree-nuts": ["tree_nut"], tree_nuts: ["tree_nut"],
  treenut: ["tree_nut"], treenuts: ["tree_nut"], cashew: ["tree_nut"], cashews: ["tree_nut"], almond: ["tree_nut"],
  almonds: ["tree_nut"], walnut: ["tree_nut"], walnuts: ["tree_nut"], pistachio: ["tree_nut"], kaju: ["tree_nut"], badam: ["tree_nut"],
  milk: ["dairy"], lactose: ["dairy"], paneer: ["dairy"], cheese: ["dairy"], doodh: ["dairy"],
  wheat: ["gluten"], maida: ["gluten"],
  soya: ["soy"], soybean: ["soy"], soybeans: ["soy"],
  eggs: ["egg"], anda: ["egg"],
  prawn: ["shellfish"], prawns: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"], lobster: ["shellfish"],
  crustacean: ["shellfish"], crustaceans: ["shellfish"], "shell fish": ["shellfish"],
};

/** "Peanuts" -> "peanut", "nuts" -> both nut labels. Unknown words are kept, never dropped. */
export function normalizeAllergens(input: string[]): string[] {
  const labels = input
    .map((word) => word.trim().toLowerCase())
    .filter((word) => word && word !== "none")
    .flatMap((word) => ALLERGEN_ALIASES[word] ?? [word]);
  return [...new Set(labels)];
}

/** Allergens the restaurants do not label, so nobody can promise a dish is free of them. */
export function untrackedAllergens(allergens: string[]): string[] {
  return allergens.filter((a) => !(KNOWN_ALLERGENS as readonly string[]).includes(a));
}

type DishFacts = Pick<Dish, "name" | "vegType" | "jainFriendly" | "allergens">;
type Rules = { diet: Diet; allergens: string[] };
export type Problem = { code: "ALLERGEN_BLOCKED" | "DIET_BLOCKED"; message: string };

function fitsDiet(dish: DishFacts, diet: Diet): boolean {
  switch (diet) {
    case "nonveg": return true;
    case "eggetarian": return dish.vegType !== "nonveg";
    case "veg": return dish.vegType === "veg";
    case "jain": return dish.vegType === "veg" && dish.jainFriendly;
  }
}

/** Why this person must not be served this dish, or null when it is fine. */
export function dishProblem(dish: DishFacts, rules: Rules): Problem | null {
  // The name check covers allergens the dataset has no label for, such as "fish" in "Fish Fry".
  const name = dish.name.toLowerCase();
  const hits = rules.allergens.filter((a) => dish.allergens.includes(a) || name.includes(a.replace("_", " ")));
  if (hits.length > 0) {
    return {
      code: "ALLERGEN_BLOCKED",
      message: `${dish.name} contains ${hits.join(", ").replaceAll("_", " ")}, which is on this user's allergen list.`,
    };
  }
  if (!fitsDiet(dish, rules.diet)) {
    return { code: "DIET_BLOCKED", message: `${dish.name} does not fit this user's ${rules.diet} diet.` };
  }
  return null;
}

/** Reasons to ask the user a second time before taking their money. */
export function askAgainReasons(total: number, budget: number | null): string[] {
  const reasons: string[] = [];
  if (total > ASK_AGAIN_ABOVE) reasons.push(`The total of ${rupees(total)} is above ${rupees(ASK_AGAIN_ABOVE)}.`);
  if (budget !== null && total > budget) reasons.push(`The total of ${rupees(total)} is ${rupees(total - budget)} over the ${rupees(budget)} budget.`);
  return reasons;
}
