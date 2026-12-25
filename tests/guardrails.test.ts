import { describe, expect, test } from "vitest";
import { askAgainReasons, dishProblem, normalizeAllergens } from "@/lib/guardrails";
import { orderStatus, orderTimeline } from "@/lib/tracking";

const dish = { name: "Lemon Rice", vegType: "veg" as const, jainFriendly: true, allergens: ["peanut"] };

describe("dishProblem", () => {
  test("blocks an allergen even when the diet fits", () => {
    expect(dishProblem(dish, { diet: "jain", allergens: ["peanut"] })?.code).toBe("ALLERGEN_BLOCKED");
    expect(dishProblem(dish, { diet: "jain", allergens: [] })).toBeNull();
  });

  test.each([
    ["veg", "egg", false], ["veg", "nonveg", false], ["veg", "veg", true],
    ["eggetarian", "egg", true], ["eggetarian", "nonveg", false],
    ["jain", "egg", false], ["nonveg", "nonveg", true],
  ] as const)("%s diet with %s dish: allowed = %s", (diet, vegType, allowed) => {
    const problem = dishProblem({ ...dish, allergens: [], vegType }, { diet, allergens: [] });
    expect(problem === null).toBe(allowed);
  });

  test("veg is not enough for Jain", () => {
    expect(dishProblem({ ...dish, allergens: [], jainFriendly: false }, { diet: "jain", allergens: [] })?.code).toBe("DIET_BLOCKED");
  });

  test("uses the name when the dataset has no label for the allergen", () => {
    const fishFry = { name: "Fish Fry", vegType: "nonveg" as const, jainFriendly: false, allergens: [] };
    expect(dishProblem(fishFry, { diet: "nonveg", allergens: ["fish"] })?.code).toBe("ALLERGEN_BLOCKED");
  });
});

test("allergen words are normalised and never dropped", () => {
  expect(normalizeAllergens([" Peanuts "])).toEqual(["peanut"]);
  expect(normalizeAllergens(["nuts"])).toEqual(["peanut", "tree_nut"]);
  expect(normalizeAllergens(["Milk", "dairy"])).toEqual(["dairy"]);
  expect(normalizeAllergens(["sesame", "none", ""])).toEqual(["sesame"]);
});

test("asks again above ₹2,000 or over budget, not at the limit", () => {
  expect(askAgainReasons(2000, null)).toHaveLength(0);
  expect(askAgainReasons(2001, null)).toHaveLength(1);
  expect(askAgainReasons(500, 500)).toHaveLength(0);
  expect(askAgainReasons(501, 500)).toHaveLength(1);
  expect(askAgainReasons(3000, 500)).toHaveLength(2);
});

test("the simulator walks through every status in order", () => {
  const placedAt = new Date("2026-12-22T12:00:00Z");
  const at = (seconds: number) => orderStatus({ placedAt, cancelledAt: null }, new Date(placedAt.getTime() + seconds * 1000));
  expect([0, 20, 60, 120, 180, 9999].map(at)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "DELIVERED"]);

  const cancelled = { placedAt, cancelledAt: new Date(placedAt.getTime() + 25_000) };
  expect(orderStatus(cancelled, new Date(placedAt.getTime() + 999_000))).toBe("CANCELLED");
  expect(orderTimeline(cancelled).map((t) => t.status)).toEqual(["PLACED", "ACCEPTED", "CANCELLED"]);
});
