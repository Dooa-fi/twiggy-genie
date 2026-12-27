/** Output schemas for the MCP tools. */
import { z } from "zod";
import { ORDER_STATUSES } from "@/lib/tracking";

const vegType = z.enum(["veg", "egg", "nonveg"]);

const restaurant = z.object({
  restaurant_id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  rating: z.number(),
  is_open: z.boolean(),
  open_hours: z.string(),
  price_band: z.number(),
  distance_km: z.number(),
});

const dish = z.object({
  dish_id: z.string(),
  name: z.string(),
  veg_type: vegType,
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  price: z.number().describe("Rupees"),
  rating: z.number(),
  eta_minutes: z.number().describe("Prep time plus travel time"),
});

const pick = z.object({
  dish_id: z.string(),
  dish: z.string(),
  restaurant: z.string(),
  price: z.number(),
  dish_rating: z.number(),
  restaurant_rating: z.number(),
  distance_km: z.number(),
  eta_minutes: z.number(),
});

export const searchResult = z.object({
  city: z.string(),
  cuisines_in_city: z.array(z.string()),
  query_match: z.enum(["all_words", "restaurant_or_cuisine", "some_words", "none"]).nullable()
    .describe("some_words: only some query words matched dish names, so say these are the closest options. none: nothing matched."),
  total_restaurants: z.number(),
  picks: z.object({ nearest: pick, fastest: pick, best_rated: pick, cheapest: pick }).nullable()
    .describe("The winning dish for each priority, across every match. The same dish can win several."),
  restaurants: z.array(restaurant.omit({ city: true, open_hours: true, price_band: true }).extend({
    eta_minutes: z.number(),
    match_count: z.number(),
    matching_dishes: z.array(dish),
  })),
  hidden_for_safety: z.object({ count: z.number(), examples: z.array(z.string()) }),
  closed_matches: z.array(z.string()).describe("Closed restaurants that matched the query"),
});

export const menu = z.object({
  restaurant,
  dishes: z.array(dish.extend({ allowed: z.boolean(), blocked_reason: z.string().nullable() })),
});

export const cart = z.object({
  restaurants: z.array(z.object({
    restaurant_id: z.string(),
    name: z.string(),
    is_open: z.boolean(),
    subtotal: z.number(),
    eta_minutes: z.number(),
  })).describe("Each restaurant is a separate delivery"),
  items: z.array(z.object({
    dish_id: z.string(),
    restaurant_id: z.string(),
    name: z.string(),
    veg_type: vegType,
    spice_level: z.number(),
    allergens: z.array(z.string()),
    price: z.number(),
    quantity: z.number(),
    line_total: z.number(),
    cooking_note: z.string().nullable(),
    added_by: z.string().nullable().describe("A friend who added this from a group order link"),
    added_at: z.string(),
    problem: z.string().nullable().describe("Why this dish is no longer safe for the user"),
  })),
  total: z.number().describe("Rupees. There are no extra fees."),
  eta_minutes: z.number().nullable().describe("When everything has arrived"),
  warnings: z.array(z.string()),
});

export const preview = z.object({
  confirmation_id: z.string(),
  expires_at: z.string(),
  cart,
  delivery_address: z.string(),
  needs_second_confirmation: z.boolean(),
  second_confirmation_reasons: z.array(z.string()),
});

const status = z.enum(ORDER_STATUSES);

export const order = z.object({
  order_id: z.string(),
  status,
  can_cancel: z.boolean(),
  restaurant: z.object({ restaurant_id: z.string(), name: z.string() }),
  items: z.array(z.object({ dish_id: z.string(), name: z.string(), price: z.number(), quantity: z.number(), cooking_note: z.string().nullable() })),
  total: z.number(),
  delivery_address: z.string(),
  eta_minutes: z.number(),
  placed_at: z.string(),
  timeline: z.array(z.object({ status, at: z.string() })),
});

export const placedOrder = order.extend({
  other_orders: z.array(order).describe("When the cart had several restaurants, the orders for the other ones"),
});

export const pastOrders = z.object({ orders: z.array(order) });
