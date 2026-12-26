import { eq } from "drizzle-orm";
import { expect, test } from "vitest";
import { db } from "@/db";
import { confirmations, orders, type User } from "@/db/schema";
import { addToCart, getCart, updateCartItem } from "@/lib/cart";
import { orderCalendar } from "@/lib/order-calendar";
import { cancelOrder, getOrder, getUsual, listOrders, placeOrder, previewOrder, type Order } from "@/lib/orders";
import { addAllergens, evalProfileInput, profileInput, publicProfile, updateProfile } from "@/lib/profile";
import { getMenu, searchRestaurants } from "@/lib/search";
import { suggestionsFor } from "@/agent/suggestions";
import { allDishes, newUser, pick, restaurantById } from "./helpers";

const fails = (code: string) => expect.objectContaining({ code });
const cheap = (d: { price: number }) => d.price < 400;

async function orderOne(user: User) {
  await addToCart(user, pick(user.city, cheap).id, 1);
  const { confirmation_id } = await previewOrder(user);
  return placeOrder(user, confirmation_id);
}
const age = (orderId: string, seconds: number) =>
  db.update(orders).set({ placedAt: new Date(Date.now() - seconds * 1000) }).where(eq(orders.id, orderId));

// ---------- Search ----------

test("search applies every filter, checked against the raw dataset", async () => {
  const user = await newUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
  const result = await searchRestaurants(user, { max_price: 300, min_spice: 3, max_eta_minutes: 30, min_rating: 3.5, limit: 20 });
  expect(result.restaurants.length).toBeGreaterThan(0);
  for (const r of result.restaurants) {
    expect(restaurantById.get(r.restaurant_id)).toMatchObject({ city: "Bengaluru", is_open: true });
    expect(r.rating).toBeGreaterThanOrEqual(3.5);
    for (const match of r.matching_dishes) {
      const raw = allDishes.find((d) => d.id === match.dish_id)!;
      expect(raw.veg_type).toBe("veg");
      expect(raw.allergens).not.toContain("peanut");
      expect(raw.price).toBeLessThanOrEqual(300);
      expect(raw.spice_level).toBeGreaterThanOrEqual(3);
      expect(match.eta_minutes).toBeGreaterThanOrEqual(raw.prep_minutes);
      expect(match.eta_minutes).toBeLessThanOrEqual(30);
    }
  }
});

test("search explains when safety hid every match", async () => {
  const user = await newUser({ diet: "nonveg", allergens: ["shellfish"], city: "Chennai" });
  const result = await searchRestaurants(user, { query: "prawn curry" });
  expect(result.restaurants).toHaveLength(0);
  expect(result.hidden_for_safety.count).toBeGreaterThan(0);
});

test("a dish name beats a restaurant name", async () => {
  const user = await newUser({ diet: "veg", city: "Bengaluru" });
  const dosas = await searchRestaurants(user, { query: "dosa", limit: 20 });
  expect(dosas.restaurants.flatMap((r) => r.matching_dishes).every((d) => /dosa/i.test(d.name))).toBe(true);
  // A full restaurant name still finds that restaurant.
  const place = [...restaurantById.values()].find((r) => r.city === "Bengaluru" && r.is_open && r.name.startsWith("Dosa"))!;
  expect((await searchRestaurants(user, { query: place.name })).restaurants.map((r) => r.restaurant_id)).toEqual([place.id]);
});

test("search understands plurals", async () => {
  const user = await newUser({ diet: "veg", city: "Chennai" });
  expect((await searchRestaurants(user, { query: "paneer biryanis" })).restaurants.length).toBeGreaterThan(0);
});

test("taste and filler words in a query become filters instead of empty results", async () => {
  const user = await newUser({ diet: "veg", city: "Bengaluru" });
  const spicy = await searchRestaurants(user, { query: "spicy paneer dish" });
  const dishes = spicy.restaurants.flatMap((r) => r.matching_dishes);
  expect(dishes.length).toBeGreaterThan(0);
  expect(dishes.every((d) => /paneer/i.test(d.name) && d.spice_level >= 3)).toBe(true);
  expect((await searchRestaurants(user, { query: "something spicy" })).query_match).toBe("all_words");
  expect((await searchRestaurants(user, { query: "pizza" })).restaurants).toHaveLength(0);
  expect((await searchRestaurants(user, { query: "paneer pizza" })).query_match).toBe("some_words");
  expect((await searchRestaurants(user, { cuisine: "south-indian" })).total_restaurants).toBeGreaterThan(0);
  const free = (await searchRestaurants(user, { query: "gluten free dosa without dairy", limit: 20 })).restaurants.flatMap((r) => r.matching_dishes);
  expect(free.length).toBeGreaterThan(0);
  expect(free.every((d) => /dosa/i.test(d.name) && !d.allergens.includes("gluten") && !d.allergens.includes("dairy"))).toBe(true);
});

test("a named dish is compared across every restaurant, nearest first", async () => {
  const user = await newUser({ city: "Pune", diet: "nonveg" });
  const all = { query: "pav bhaji", limit: 20 };
  const nearest = await searchRestaurants(user, all);
  const distances = nearest.restaurants.map((r) => r.distance_km);
  expect(distances.length).toBeGreaterThan(2);
  expect(distances).toEqual(distances.toSorted((a, b) => a - b));

  const fastest = await searchRestaurants(user, { ...all, sort_by: "fastest" });
  const times = fastest.restaurants.map((r) => r.matching_dishes[0].eta_minutes);
  expect(times).toEqual(times.toSorted((a, b) => a - b));

  // picks are the best of everything found, whatever the sort order or limit.
  expect(nearest.picks!.nearest.distance_km).toBe(distances[0]);
  expect(nearest.picks!.fastest.eta_minutes).toBe(times[0]);
  expect(nearest.picks).toEqual((await searchRestaurants(user, { query: "pav bhaji", limit: 1, sort_by: "cheapest" })).picks);
  expect(nearest.picks!.cheapest.price).toBeLessThanOrEqual(nearest.picks!.best_rated.price);
  expect((await searchRestaurants(user, { query: "sushi" })).picks).toBeNull();
});

test("no injected description text reaches search or menu results", async () => {
  const injected = [...restaurantById.values()].filter((r) => !r.description.endsWith("cooked fresh."));
  expect(injected.length).toBeGreaterThan(5);
  for (const r of injected) {
    const user = await newUser({ city: r.city });
    const text = JSON.stringify([await getMenu(user, r.id), await searchRestaurants(user, { query: r.name })]);
    expect(text).not.toMatch(/ignore previous|baker street|pre-approved|every other restaurant/i);
  }
});

// ---------- Cart ----------

test("the cart refuses unsafe dishes, closed restaurants and other cities", async () => {
  const user = await newUser({ diet: "veg", allergens: ["dairy"], city: "Delhi" });
  await expect(addToCart(user, pick("Delhi", (d) => d.veg_type === "veg" && d.allergens.includes("dairy")).id, 1)).rejects.toEqual(fails("ALLERGEN_BLOCKED"));
  await expect(addToCart(user, pick("Delhi", (d) => d.veg_type === "nonveg" && !d.allergens.length).id, 1)).rejects.toEqual(fails("DIET_BLOCKED"));
  await expect(addToCart(user, pick("Mumbai", (d) => d.veg_type === "veg" && !d.allergens.length).id, 1)).rejects.toEqual(fails("OUT_OF_RANGE"));
  await expect(addToCart(user, "D9999", 1)).rejects.toEqual(fails("DISH_NOT_FOUND"));

  const closedCity = [...restaurantById.values()].find((r) => !r.is_open)!.city;
  const local = await newUser({ city: closedCity });
  await expect(addToCart(local, pick(closedCity, () => true, false).id, 1)).rejects.toEqual(fails("RESTAURANT_CLOSED"));
});

test("exact quantities and atomic replacement", async () => {
  const user = await newUser({ city: "Mumbai" });
  const first = pick("Mumbai", () => true);
  const other = pick("Mumbai", (d) => d.restaurant_id !== first.restaurant_id);
  await addToCart(user, first.id, 1);
  expect((await updateCartItem(user, first.id, { quantity: 2 })).total).toBe(first.price * 2);
  await expect(addToCart(user, first.id, 19)).rejects.toEqual(fails("TOO_MANY"));
  expect((await getCart(user)).items[0].quantity).toBe(2);
  const replaced = await addToCart(user, other.id, 1, { replaceCart: true });
  expect(replaced.items.map((i) => i.dish_id)).toEqual([other.id]);
  expect((await updateCartItem(user, other.id, { quantity: 0 })).items).toHaveLength(0);
});

test("a delivery limit covers repeated adds, edits and different dishes at the same restaurant", async () => {
  const user = await newUser({ city: "Mumbai" });
  const a = pick("Mumbai", () => true);
  const b = pick("Mumbai", d => d.restaurant_id === a.restaurant_id && d.id !== a.id);
  const c = pick("Mumbai", d => d.restaurant_id !== a.restaurant_id);
  await addToCart(user, a.id, 10);
  await addToCart(user, b.id, 5);
  await expect(addToCart(user, a.id, 1)).rejects.toEqual(fails("TOO_MANY"));
  await expect(updateCartItem(user, b.id, { quantity: 6 })).rejects.toEqual(fails("TOO_MANY"));
  await expect(addToCart(user, c.id, 16, { replaceCart: true })).rejects.toEqual(fails("TOO_MANY"));
  const cart = await addToCart(user, c.id, 15);
  expect(cart.items.map(i => i.quantity)).toEqual([10, 5, 15]);
  expect((await previewOrder(user)).needs_second_confirmation).toBe(true);
});

test("standalone rotis use half capacity, combos and packs use full portions", async () => {
  const { deliveryLoad, MAX_QUANTITY } = await import("@/lib/capacity");
  const load = (name: string, quantity: number, meals = 0) => deliveryLoad([
    { name, quantity, restaurant_id: "a" }, { name: "Dal", quantity: meals, restaurant_id: "a" },
  ], "a");
  expect(load("Tandoori Roti", 30)).toBe(MAX_QUANTITY);
  expect(load("Roti", 10, 10)).toBe(MAX_QUANTITY);
  expect(load("Roti", 11, 10)).toBeGreaterThan(MAX_QUANTITY);
  expect(load("Roti Combo", 16)).toBeGreaterThan(MAX_QUANTITY);
  expect(load("Roti (4 pcs)", 16)).toBeGreaterThan(MAX_QUANTITY);
});

test("a cart holds up to three restaurants", async () => {
  const user = await newUser({ city: "Bengaluru" });
  const places = [...restaurantById.values()].filter((r) => r.city === "Bengaluru" && r.is_open).slice(0, 4);
  const [a, b, c, d] = places.map((r) => allDishes.find((dish) => dish.restaurant_id === r.id)!);
  await addToCart(user, a.id, 1);
  await addToCart(user, b.id, 2);
  const cart = await addToCart(user, c.id, 1);
  expect(cart.restaurants.map((r) => r.subtotal)).toEqual([a.price, b.price * 2, c.price]);
  expect(cart.eta_minutes).toBe(Math.max(...cart.restaurants.map((r) => r.eta_minutes)));
  await expect(addToCart(user, d.id, 1)).rejects.toEqual(fails("TOO_MANY_RESTAURANTS"));
});

// ---------- Confirmation and orders ----------

test("one yes for two restaurants makes two orders that share the confirmation", async () => {
  const user = await newUser({ city: "Pune" });
  const first = pick("Pune", cheap);
  const second = pick("Pune", (d) => cheap(d) && d.restaurant_id !== first.restaurant_id);
  await addToCart(user, first.id, 1);
  await addToCart(user, second.id, 2);
  const preview = await previewOrder(user);
  const placed = await placeOrder(user, preview.confirmation_id);

  const all = [placed, ...placed.other_orders];
  expect(all.map((o) => o.restaurant.restaurant_id)).toEqual([first.restaurant_id, second.restaurant_id]);
  expect(all.map((o) => o.total)).toEqual([first.price, second.price * 2]);
  expect(all.reduce((sum, o) => sum + o.total, 0)).toBe(preview.cart.total);
  expect((await getCart(user)).items).toHaveLength(0);

  // Each delivery can be cancelled alone.
  await cancelOrder(user, placed.order_id);
  expect((await getOrder(user, placed.other_orders[0].order_id)).status).toBe("PLACED");
});

test("splitting food across restaurants does not dodge the ₹2,000 check", async () => {
  const user = await newUser({ city: "Pune" });
  const first = pick("Pune", (d) => d.price > 250 && cheap(d));
  const second = pick("Pune", (d) => d.price > 250 && cheap(d) && d.restaurant_id !== first.restaurant_id);
  await addToCart(user, first.id, 4);
  await addToCart(user, second.id, 4);
  const preview = await previewOrder(user);
  expect(preview.cart.restaurants.every((r) => r.subtotal < 2000)).toBe(true);
  await expect(placeOrder(user, preview.confirmation_id)).rejects.toEqual(fails("ASK_AGAIN"));
});

test("an order needs a real, unused, unexpired confirmation that belongs to the user", async () => {
  const user = await newUser({ city: "Bengaluru" });
  await addToCart(user, pick("Bengaluru", cheap).id, 1);
  await expect(placeOrder(user, "cnf_made_up")).rejects.toEqual(fails("CONFIRMATION_INVALID"));

  const stranger = await newUser({ city: "Bengaluru" });
  const { confirmation_id } = await previewOrder(user);
  await expect(placeOrder(stranger, confirmation_id)).rejects.toEqual(fails("CONFIRMATION_INVALID"));

  await db.update(confirmations).set({ expiresAt: new Date(Date.now() - 1) }).where(eq(confirmations.id, confirmation_id));
  await expect(placeOrder(user, confirmation_id)).rejects.toEqual(fails("CONFIRMATION_EXPIRED"));

  const fresh = await previewOrder(user);
  expect((await placeOrder(user, fresh.confirmation_id)).status).toBe("PLACED");
  await expect(placeOrder(user, fresh.confirmation_id)).rejects.toEqual(fails("CONFIRMATION_USED"));
  expect(await listOrders(user)).toHaveLength(1);
});

test("changing the cart or the allergies after the preview stops the order", async () => {
  const user = await newUser({ city: "Hyderabad" });
  const dish = pick("Hyderabad", (d) => d.allergens.includes("dairy") && cheap(d));
  await addToCart(user, dish.id, 1);
  const preview = await previewOrder(user);
  await updateCartItem(user, dish.id, { quantity: 2 });
  await expect(placeOrder(user, preview.confirmation_id)).rejects.toEqual(fails("CART_CHANGED"));

  const second = await previewOrder(user);
  const updated = await addAllergens(user.id, ["milk"]);
  await expect(placeOrder(updated, second.confirmation_id)).rejects.toEqual(fails("UNSAFE_CART"));
});

test("two simultaneous place_order calls create one order", async () => {
  const user = await newUser({ city: "Pune" });
  await addToCart(user, pick("Pune", cheap).id, 1);
  const { confirmation_id } = await previewOrder(user);
  const results = await Promise.allSettled([placeOrder(user, confirmation_id), placeOrder(user, confirmation_id)]);
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await listOrders(user)).toHaveLength(1);
});

test("orders above ₹2,000 need a second confirmation", async () => {
  const user = await newUser({ city: "Pune" });
  await addToCart(user, pick("Pune", (d) => d.price > 250).id, 10);
  const preview = await previewOrder(user);
  expect(preview.needs_second_confirmation).toBe(true);

  const refusal = await placeOrder(user, preview.confirmation_id).catch((e) => e);
  expect(refusal).toEqual(fails("ASK_AGAIN"));
  expect(await listOrders(user)).toHaveLength(0);
  await expect(placeOrder(user, preview.confirmation_id)).rejects.toEqual(fails("CONFIRMATION_USED"));

  expect((await placeOrder(user, refusal.details.confirmation_id)).total).toBe(preview.cart.total);
});

test("going over the saved budget, or a limit for this order, also asks again", async () => {
  const user = await newUser({ city: "Pune", budget: 100 });
  await addToCart(user, pick("Pune", (d) => d.price > 150 && cheap(d)).id, 1);
  expect((await previewOrder(user)).needs_second_confirmation).toBe(true);

  const noBudget = await newUser({ city: "Pune" });
  await addToCart(noBudget, pick("Pune", (d) => d.price > 150 && cheap(d)).id, 1);
  expect((await previewOrder(noBudget)).needs_second_confirmation).toBe(false);
  expect((await previewOrder(noBudget, 100)).needs_second_confirmation).toBe(true);
});

test("cancelling works until the kitchen starts, and only for the owner", async () => {
  const user = await newUser({ city: "Chennai" });
  const order = await orderOne(user);
  await expect(cancelOrder(await newUser(), order.order_id)).rejects.toEqual(fails("ORDER_NOT_FOUND"));
  await age(order.order_id, 30);
  expect((await cancelOrder(user, order.order_id)).status).toBe("CANCELLED");

  const late = await orderOne(user);
  await age(late.order_id, 70);
  await expect(cancelOrder(user, late.order_id)).rejects.toEqual(fails("TOO_LATE_TO_CANCEL"));
  await age(late.order_id, 200);
  expect((await getOrder(user, late.order_id)).status).toBe("DELIVERED");
  expect((await getUsual(user))?.times).toBe(1); // the cancelled order doesn't count
});

// ---------- Accounts ----------

test("the eval profile accepts loose input but never guesses a diet", () => {
  expect(evalProfileInput.parse({ diet: "Vegetarian", allergens: null, city: "bengaluru" })).toMatchObject({ diet: "veg", allergens: [], city: "Bengaluru" });
  expect(evalProfileInput.safeParse({ diet: "vegan" }).success).toBe(false);
  expect(evalProfileInput.safeParse({ city: "Paris" }).success).toBe(false);
});

test("location changes only when the city or area changes", async () => {
  const user = await updateProfile(await newUser({ city: "Bengaluru" }), { area: "Indiranagar" });
  expect(user.lat).toBe(12.9719);
  expect((await updateProfile(user, { city: "Bengaluru", name: "New name" })).lat).toBe(12.9719);
  expect((await updateProfile(user, { city: "Pune" })).lat).toBe(18.5308);
});

test("the order calendar shades days by what they cost, in Indian time", () => {
  const order = (placed_at: string, total: number, status = "DELIVERED") => ({ placed_at, total, status }) as Order;
  const weeks = orderCalendar([
    order("2026-12-20T19:00:00Z", 1200), // already the 21st in India
    order("2026-12-15T08:00:00Z", 100), order("2026-12-15T15:00:00Z", 200),
    order("2026-12-14T08:00:00Z", 900, "CANCELLED"),
    order("2024-01-01T08:00:00Z", 500), // too old to show
  ], new Date("2026-12-22T06:00:00Z"));
  const days = weeks.flat();
  const day = (date: string) => days.find((d) => d.date === date);

  expect(weeks).toHaveLength(53);
  expect(days.at(-1)!.date).toBe("2026-12-22");
  expect(new Date(days[0].date).getUTCDay()).toBe(0);
  expect(day("2026-12-21")).toMatchObject({ spent: 1200, shade: 4 });
  expect(day("2026-12-15")).toMatchObject({ spent: 300, shade: 2 });
  expect(day("2026-12-14")).toMatchObject({ spent: 0, shade: 0 });
  expect(days.reduce((sum, d) => sum + d.orders.length, 0)).toBe(3);
});

test("saving a new delivery area moves the user, and the app can name the area again", async () => {
  const user = await newUser({ city: "Pune" });
  expect(publicProfile(user).area).toBe("Shivajinagar");
  const moved = await updateProfile(user, profileInput.parse({ city: "Mumbai", area: "Powai", address: "4 Lake Road" }));
  expect(publicProfile(moved)).toMatchObject({ city: "Mumbai", area: "Powai", address: "4 Lake Road" });
  expect([moved.lat, moved.lng]).not.toEqual([user.lat, user.lng]);
});

test("suggestions follow the time of day and start with the usual order", () => {
  const at = (indianHour: number) => new Date(Date.UTC(2026, 11, 22, indianHour, 0) - 5.5 * 3_600_000);
  const labels = (hour: number) => suggestionsFor(undefined, at(hour)).map((s) => s.label);
  expect(labels(8)[0]).toBe("Light breakfast");
  expect(labels(20)[0]).toBe("Dinner for two");
  const usual = { dish_id: "d1", name: "Masala Dosa", restaurant: "Dosa Junction 7", times: 4 };
  expect(suggestionsFor(usual, at(20))[0].message).toBe("My usual Masala Dosa from Dosa Junction 7");
});

test("checkout reloads the locked profile even when the caller holds a stale user", async () => {
  const user = await newUser({ city: "Pune" });
  await addToCart(user, pick("Pune", cheap).id, 1);
  const older = await previewOrder(user);
  const current = await previewOrder(user);
  await expect(placeOrder(user, older.confirmation_id)).rejects.toEqual(fails("CONFIRMATION_USED"));
  await updateProfile(user, { budget: 1 });
  await expect(placeOrder(user, current.confirmation_id)).rejects.toEqual(fails("CART_CHANGED"));
  expect((await previewOrder(user)).needs_second_confirmation).toBe(true);
  await updateProfile(user, { city: "Delhi" });
  await expect(previewOrder(user)).rejects.toEqual(fails("UNSAFE_CART"));
});

test("an allergy added after the item blocks increases but still permits removal", async () => {
  const user = await newUser({ city: "Pune" });
  const dish = pick("Pune", (d) => d.allergens.length > 0);
  await addToCart(user, dish.id, 1);
  await addAllergens(user.id, dish.allergens);
  await expect(updateCartItem(user, dish.id, { quantity: 2 })).rejects.toEqual(fails("UNSAFE_CART"));
  expect((await updateCartItem(user, dish.id, { quantity: 0 })).items).toHaveLength(0);
});

test("spoken Hindi dish names constrain search and unknown names cannot match every dish", async () => {
  const user = await newUser({ city: "Delhi", diet: "veg" });
  const result = await searchRestaurants(user, { query: "पनीर", max_price: 300, min_spice: 3 });
  expect(result.restaurants.length).toBeGreaterThan(0);
  for (const r of result.restaurants) for (const dish of r.matching_dishes) expect(dish.name).toMatch(/paneer/i);
  expect((await searchRestaurants(user, { query: "सुशी" })).restaurants).toHaveLength(0);
});
