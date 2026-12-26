import { expect, test } from "vitest";
import { addToGroup, shareCart, viewGroup } from "@/lib/group";
import { placeOrder, previewOrder } from "@/lib/orders";
import { newUser, pick } from "./helpers";

const fails = (code: string) => expect.objectContaining({ code });

test("friends add to the host's cart, safe for both of them", async () => {
  const host = await newUser({ diet: "nonveg", allergens: ["dairy"], city: "Pune" });
  const friend = await newUser({ diet: "veg", allergens: ["peanut"], city: "Delhi" });
  const code = await shareCart(host);

  const ok = pick("Pune", (d) => d.veg_type === "veg" && d.allergens.length === 0);
  expect((await addToGroup(code, friend, ok.id, 2)).items).toMatchObject([{ dish_id: ok.id, quantity: 2 }]);
  await expect(addToGroup(code, friend, pick("Pune", (d) => d.veg_type === "nonveg").id, 1)).rejects.toEqual(fails("DIET_BLOCKED"));
  await expect(addToGroup(code, friend, pick("Pune", (d) => d.veg_type === "veg" && d.allergens.includes("dairy")).id, 1)).rejects.toEqual(fails("ALLERGEN_BLOCKED"));

  const view = await viewGroup(code, friend, "paneer");
  expect(view).toMatchObject({ city: "Pune", cart: { total: ok.price * 2 } });
  expect(view.results!.restaurants.flatMap((r) => r.matching_dishes).every((d) => d.veg_type === "veg" && !d.allergens.includes("dairy"))).toBe(true);
});

test("simultaneous adds all land, and each one voids the host's preview", async () => {
  const host = await newUser({ diet: "veg", city: "Bengaluru" });
  const friends = await Promise.all([1, 2, 3, 4, 5].map(() => newUser({ diet: "veg", city: "Bengaluru" })));
  const code = await shareCart(host);
  const dish = pick("Bengaluru", (d) => d.veg_type === "veg" && d.allergens.length === 0);

  await addToGroup(code, friends[0], dish.id, 1);
  const { confirmation_id } = await previewOrder(host);
  await Promise.all(friends.map((f) => addToGroup(code, f, dish.id, 1)));
  expect((await viewGroup(code, host)).cart.items[0].quantity).toBe(6);
  await expect(placeOrder(host, confirmation_id)).rejects.toEqual(fails("CART_CHANGED"));
});

test("a new link replaces the old one", async () => {
  const host = await newUser();
  const old = await shareCart(host);
  await shareCart(host);
  await expect(viewGroup(old, host)).rejects.toEqual(fails("GROUP_EXPIRED"));
});
