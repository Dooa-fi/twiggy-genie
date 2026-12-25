import { z } from "zod";
import { handle, requireUser } from "@/lib/http";
import { searchFilters, searchRestaurants } from "@/lib/search";

const number = z.coerce.number();

/** Query strings only carry text, so numbers, booleans and lists are converted first. */
const queryInput = z.object({
  query: z.string(), cuisine: z.string(), sort_by: z.string(),
  veg_only: z.enum(["true", "false"]).transform((v) => v === "true"),
  exclude_allergens: z.string().transform((v) => v.split(",")),
  max_price: number, min_rating: number, max_eta_minutes: number, min_spice: number, max_spice: number, limit: number,
}).partial().pipe(searchFilters);

export const GET = handle(async (request) => {
  const user = await requireUser(request);
  return searchRestaurants(user, queryInput.parse(Object.fromEntries(new URL(request.url).searchParams)));
});
