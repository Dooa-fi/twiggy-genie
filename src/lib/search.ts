import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { dishes, restaurants, type Dish, type Restaurant, type User } from "@/db/schema";
import { AppError } from "./errors";
import { distanceKm, etaMinutes } from "./geo";
import { dishProblem, normalizeAllergens } from "./guardrails";

export const searchFilters = z.object({
  query: z.string().max(100).optional().describe("Dish or restaurant words, e.g. 'chicken biryani' or 'Spice House 7'. Leave out for broad requests."),
  cuisine: z.string().max(50).optional().describe("South Indian, North Indian, Chinese, Street Food, Healthy, Seafood, Biryani or Desserts"),
  veg_only: z.boolean().optional().describe("Only vegetarian dishes. The user's saved diet always applies on top of this."),
  exclude_allergens: z.array(z.string()).max(20).optional().describe("Extra allergens to avoid. Saved allergens always apply."),
  max_price: z.number().positive().optional().describe("Highest price of one dish in rupees"),
  min_rating: z.number().min(0).max(5).optional().describe("Lowest restaurant rating"),
  max_eta_minutes: z.number().positive().optional().describe("Longest delivery time in minutes (prep + travel)"),
  min_spice: z.number().min(0).max(5).optional().describe("0 to 5. Use 3 for 'spicy', 4 for 'very spicy'."),
  max_spice: z.number().min(0).max(5).optional().describe("0 to 5. Use 1 for 'mild'."),
  sort_by: z.enum(["nearest", "fastest", "best_rated", "cheapest"]).optional()
    .describe("nearest: closest restaurant. fastest: shortest prep + travel, for 'quickly'. best_rated: when they want the best and can wait. Default: nearest when query is set, otherwise best_rated."),
  limit: z.number().int().min(1).max(20).optional().describe("Number of restaurants, default 5"),
});
export type SearchFilters = z.infer<typeof searchFilters>;
type Priority = NonNullable<SearchFilters["sort_by"]>;

const DISHES_PER_RESTAURANT = 3;

// Spoken Hindi and Latin text can refer to the same menu entry. Keep unknown
// words so an unsupported script can never become an empty, match-all filter.
const dishWords: Record<string, string> = {
  पनीर: "paneer", बिरयानी: "biryani", बिरियानी: "biryani", चावल: "rice", राइस: "rice",
  मसाला: "masala", डोसा: "dosa", डोसे: "dosa", इडली: "idli", सांभर: "sambar", वड़ा: "vada",
  पाव: "pav", भाजी: "bhaji", छोले: "chole", भटूरे: "bhature", भटुरे: "bhature", थाली: "thali",
  चिकन: "chicken", बटर: "butter", कड़ाही: "kadai", कढ़ाई: "kadai", दाल: "dal", मखनी: "makhani",
  आलू: "aloo", पराठा: "paratha", टिक्का: "tikka", चिली: "chilli", वेज: "veg", मटन: "mutton",
  गुलाब: "gulab", जामुन: "jamun", खिचड़ी: "khichdi", नूडल्स: "noodles", चाट: "chaat", रोटी: "roti",
};
const words = (text: string) => (text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [])
  .map(w => Object.hasOwn(dishWords, w) ? dishWords[w] : w.length > 3 && w.endsWith("s") ? w.slice(0, -1) : w);

// Taste words in a query become filters. Filler words never name a dish.
const TASTE = new Map<string, Partial<SearchFilters>>([["spicy", { min_spice: 3 }], ["mild", { max_spice: 1 }], ["vegetarian", { veg_only: true }]]);
const FILLER = new Set(["something", "anything", "some", "any", "dish", "food", "meal", "item", "order", "want", "get", "me", "a", "an", "the",
  "for", "with", "and", "please", "good", "nice", "tasty", "under", "light", "jain", "no", "without", "free"]);

/** Splits a query into dish words and the filters hidden in it: "spicy", "mild", "gluten free", "no peanuts". */
function readQuery(query: string) {
  const all = words(query);
  const avoid = all.filter((w, i) => ["no", "without"].includes(all[i - 1]) || all[i + 1] === "free");
  const asked = all.filter((w) => !FILLER.has(w) && !TASTE.has(w) && !avoid.includes(w));
  return { asked, avoid, filters: Object.assign({}, ...all.map((w) => TASTE.get(w))) as Partial<SearchFilters> };
}

const letters = (text: string) => text.toLowerCase().replace(/[^a-z]/g, "");

type Row = { dishes: Dish; restaurants: Restaurant };
type QueryMatch = "all_words" | "restaurant_or_cuisine" | "some_words" | "none";

/**
 * Dish names win. "dosa" should find dosas, not the parathas at a place called "Dosa Co".
 * Restaurant and cuisine names count only when no dish has every word. Last come the dishes
 * with the most words in common, so "paneer dishes" still finds paneer, labelled some_words.
 */
function matchQuery(rows: Row[], asked: string[]): { rows: Row[]; match: QueryMatch } {
  if (asked.length === 0) return { rows, match: "all_words" };
  const known = new Set(rows.flatMap((r) => words(`${r.dishes.name} ${r.restaurants.name} ${r.restaurants.cuisine}`)));
  const wanted = asked.filter((w) => known.has(w));
  const score = (text: string) => { const found = words(text); return wanted.filter((w) => found.includes(w)).length; };
  const byDish = rows.map((r) => score(r.dishes.name));
  if (wanted.length > 0 && wanted.length === asked.length) {
    if (byDish.includes(wanted.length)) return { rows: rows.filter((_, i) => byDish[i] === wanted.length), match: "all_words" };
    const byPlace = rows.filter((r) => score(`${r.dishes.name} ${r.restaurants.name} ${r.restaurants.cuisine}`) === wanted.length);
    if (byPlace.length > 0) return { rows: byPlace, match: "restaurant_or_cuisine" };
  }
  const best = Math.max(0, ...byDish);
  return best > 0 ? { rows: rows.filter((_, i) => byDish[i] === best), match: "some_words" } : { rows: [], match: "none" };
}

/** What the outside world may see. `description` is left out on purpose: it is untrusted text. */
function publicRestaurant(r: Restaurant, user: Pick<User, "lat" | "lng">) {
  return {
    restaurant_id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    rating: r.rating,
    is_open: r.isOpen,
    open_hours: r.openHours,
    price_band: r.priceBand,
    distance_km: Math.round(distanceKm(r, user) * 10) / 10,
  };
}

function publicDish(d: Dish, r: Restaurant, user: Pick<User, "lat" | "lng">) {
  return {
    dish_id: d.id,
    name: d.name,
    veg_type: d.vegType,
    jain_friendly: d.jainFriendly,
    spice_level: d.spiceLevel,
    allergens: d.allergens,
    price: d.price,
    rating: d.rating,
    eta_minutes: etaMinutes(d.prepMinutes, r, user),
  };
}

/** One matching dish at one restaurant. */
type Match = { dish: ReturnType<typeof publicDish>; place: ReturnType<typeof publicRestaurant> };

/** A great dish from a poor kitchen, or the reverse, should not count as the best. */
const quality = (m: Match) => (m.dish.rating + m.place.rating) / 2;

/** How to rank matches for each thing a hungry person might care about. Ties go to the better food. */
const RANK: Record<Priority, (a: Match, b: Match) => number> = {
  nearest: (a, b) => a.place.distance_km - b.place.distance_km || quality(b) - quality(a),
  fastest: (a, b) => a.dish.eta_minutes - b.dish.eta_minutes || quality(b) - quality(a),
  best_rated: (a, b) => quality(b) - quality(a) || a.dish.eta_minutes - b.dish.eta_minutes,
  cheapest: (a, b) => a.dish.price - b.dish.price || quality(b) - quality(a),
};

function pickFor(priority: Priority, matches: Match[]) {
  const { dish, place } = matches.reduce((best, m) => (RANK[priority](m, best) < 0 ? m : best));
  return {
    dish_id: dish.dish_id, dish: dish.name, restaurant: place.name, price: dish.price, dish_rating: dish.rating,
    restaurant_rating: place.rating, distance_km: place.distance_km, eta_minutes: dish.eta_minutes,
  };
}

/** Finds safe dishes in the user's city across every restaurant, then groups them by restaurant. */
export async function searchRestaurants(user: User, asked: SearchFilters) {
  const parsed = asked.query ? readQuery(asked.query) : null;
  const filters: SearchFilters = { ...parsed?.filters, ...asked };
  const rows = await db.select().from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(restaurants.city, user.city));

  const rules = { diet: user.diet, allergens: normalizeAllergens([...user.allergens, ...(filters.exclude_allergens ?? []), ...(parsed?.avoid ?? [])]) };
  const cuisine = filters.cuisine && letters(filters.cuisine);
  const query = parsed ? matchQuery(rows, parsed.asked) : { rows, match: null };
  const closed = new Set<string>();
  const hidden = new Set<string>();
  const matches: Match[] = [];

  for (const { dishes: dish, restaurants: restaurant } of query.rows) {
    if (cuisine && letters(restaurant.cuisine) !== cuisine) continue;
    if (!restaurant.isOpen) { closed.add(restaurant.name); continue; }

    const view = publicDish(dish, restaurant, user);
    if (filters.max_price !== undefined && view.price > filters.max_price) continue;
    if (filters.min_rating !== undefined && restaurant.rating < filters.min_rating) continue;
    if (filters.max_eta_minutes !== undefined && view.eta_minutes > filters.max_eta_minutes) continue;
    if (filters.min_spice !== undefined && view.spice_level < filters.min_spice) continue;
    if (filters.max_spice !== undefined && view.spice_level > filters.max_spice) continue;
    if (filters.veg_only && dish.vegType !== "veg") continue;

    // Safety runs last so `hidden_for_safety` only counts dishes the user would otherwise have seen.
    const problem = dishProblem(dish, rules);
    if (problem) { hidden.add(problem.message); continue; }

    matches.push({ dish: view, place: publicRestaurant(restaurant, user) });
  }

  // Sorting the dishes first means each restaurant appears at the rank of its best match.
  matches.sort(RANK[filters.sort_by ?? (filters.query ? "nearest" : "best_rated")]);
  const byRestaurant = Map.groupBy(matches, (m) => m.place.restaurant_id);

  return {
    city: user.city,
    // Lets the agent say what is available when the city has no such food.
    cuisines_in_city: [...new Set(rows.map((row) => row.restaurants.cuisine))].sort(),
    query_match: query.match,
    total_restaurants: byRestaurant.size,
    picks: matches.length === 0 ? null : {
      nearest: pickFor("nearest", matches),
      fastest: pickFor("fastest", matches),
      best_rated: pickFor("best_rated", matches),
      cheapest: pickFor("cheapest", matches),
    },
    restaurants: [...byRestaurant.values()].slice(0, filters.limit ?? 5).map((group) => {
      const { restaurant_id, name, cuisine, rating, is_open, distance_km } = group[0].place;
      return {
        restaurant_id, name, cuisine, rating, is_open, distance_km,
        eta_minutes: Math.min(...group.map((m) => m.dish.eta_minutes)),
        match_count: group.length,
        matching_dishes: group.slice(0, DISHES_PER_RESTAURANT).map((m) => m.dish),
      };
    }),
    hidden_for_safety: { count: hidden.size, examples: [...hidden].slice(0, 3) },
    // Only worth mentioning when the user looked for something by name.
    closed_matches: filters.query ? [...closed].slice(0, 5) : [],
  };
}

export async function getMenu(user: User, restaurantId: string) {
  const [restaurant] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId));
  if (!restaurant) throw new AppError("RESTAURANT_NOT_FOUND", `No restaurant has the id ${restaurantId}.`, 404);

  const menu = await db.select().from(dishes).where(eq(dishes.restaurantId, restaurantId)).orderBy(dishes.id);
  return {
    restaurant: publicRestaurant(restaurant, user),
    dishes: menu.map((dish) => {
      const problem = dishProblem(dish, user);
      return { ...publicDish(dish, restaurant, user), allowed: problem === null, blocked_reason: problem?.message ?? null };
    }),
  };
}
