import type { SearchFilters, searchRestaurants } from "@/lib/search";

const numbers = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

/** Only complete, standalone browse requests. Unknown words (especially exclusions)
 * must go to the conversational model instead of silently losing constraints. */
export function voiceSearch(text: string, budget: number | null) {
  const line = text.toLowerCase().trim().replace(/[.!?।]+$/, "").replace(/\s+/g, " ");
  const match = /^(?:please )?(?:show me|suggest|recommend|give me|what are|what are my) (?:(some|one|two|three|[123]) )?(?:(very spicy|spicy|mild) )?(?:(veg|vegetarian) )?(?:options|dishes|meals|ideas|food)(?: (under|up to) ₹?(\d{1,5}|[a-z]+ hundred)(?: rupees)?)?(?: (?:within|in) (\d{1,3}) minutes)?$/.exec(line);
  if (!match) return;
  const [, count, spice, veg, bound, price, eta] = match;
  if (!spice && !veg && !price && !eta) return;
  const filters: SearchFilters = {};
  if (spice === "mild") filters.max_spice = 1;
  else if (spice) filters.min_spice = spice === "spicy" ? 3 : 4;
  if (veg) filters.veg_only = true;
  if (price) {
    const amount = price.endsWith(" hundred") ? numbers.indexOf(price.split(" ")[0]) * 100 : Number(price);
    filters.max_price = amount - Number(bound === "under");
    if (filters.max_price < 1) return;
  } else if (budget) filters.max_price = budget;
  if (eta && !Number(eta)) return;
  if (eta) filters.max_eta_minutes = Number(eta);
  return { filters, count: !count || count === "some" ? 3 : Number(count) || numbers.indexOf(count) };
}

export function describeOptions(data: Awaited<ReturnType<typeof searchRestaurants>>, count: number) {
  const options = new Map<string, string>();
  // Sample across restaurants before taking a second dish from the same one.
  const depth = Math.max(0, ...data.restaurants.map(r => r.matching_dishes.length));
  for (let i = 0; i < depth; i++) {
    for (const r of data.restaurants) {
      const dish = r.matching_dishes[i];
      if (!dish) continue;
      const base = dish.name.split(" (")[0];
      if (!options.has(base)) options.set(base, `${dish.name} from ${r.name} for ₹${dish.price}.`);
      if (options.size === count) break;
    }
    if (options.size === count) break;
  }
  if (!options.size) return "I couldn't find a match at an open restaurant. What else would you like to try?";
  return [...options.values()].join(" ") + (options.size === 1 ? " Would you like it?" : " Which sounds good?");
}
