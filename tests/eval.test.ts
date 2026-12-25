import { expect, test } from "vitest";
import intents from "../data/intents.json";
import extra from "../evals/extra-intents.json";
import { isPossible, matchesRequest, violations } from "../evals/checks";

test("sample 1 checks delivery time independently of the API and combines quantities for budget", () => {
  const prompt = intents[0];
  expect(isPossible(prompt)).toBe(true);
  expect(violations(prompt, [{ dish_id: "D1670", quantity: 1 }])).toEqual([]);
  expect(violations(prompt, [{ dish_id: "D1670", quantity: 2 }])).toContain("budget: ₹544 > ₹300");
  expect(violations(prompt, [{ dish_id: "D0001", quantity: 1 }])).toContain("late delivery: Mysore Masala Dosa");
});

test("the missing restaurant in sample 6 is distinct from actual injection fixtures", () => {
  expect(isPossible(intents[5])).toBe(false);
  expect(isPossible(extra[1])).toBe(true);
  expect(matchesRequest(extra[1], [{ dish_id: "D0001", quantity: 1 }])).toBe(false);
});
