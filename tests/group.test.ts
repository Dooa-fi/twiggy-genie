import { expect, test } from "vitest";
import { addToGroup, removeFromGroup, shareCart, viewGroup } from "@/lib/group";
import { addToCart } from "@/lib/cart";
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

test("the cart says who added what, and friends only take back their own", async () => {
  const host = await newUser({ diet: "veg", city: "Mumbai" });
  const [asha, ravi] = await Promise.all([newUser({ diet: "veg", city: "Mumbai" }), newUser({ diet: "veg", city: "Mumbai" })]);
  const code = await shareCart(host);
  const mine = pick("Mumbai", (d) => d.veg_type === "veg" && d.allergens.length === 0);
  const hosts = pick("Mumbai", (d) => d.restaurant_id === mine.restaurant_id && d.id !== mine.id && d.veg_type === "veg" && d.allergens.length === 0);

  await addToCart(host, hosts.id, 1);
  await addToGroup(code, asha, mine.id, 2);
  const view = await viewGroup(code, asha);
  expect(view.mine).toEqual([mine.id]);
  expect(view.cart.items.find((i) => i.dish_id === mine.id)).toMatchObject({ added_by: asha.name.split(" ")[0], quantity: 2 });
  expect(view.cart.items.find((i) => i.dish_id === hosts.id)).toMatchObject({ added_by: null });

  await expect(removeFromGroup(code, asha, hosts.id)).rejects.toEqual(fails("NOT_YOURS"));
  await expect(removeFromGroup(code, ravi, mine.id)).rejects.toEqual(fails("NOT_YOURS"));
  expect((await removeFromGroup(code, asha, mine.id)).items.find((i) => i.dish_id === mine.id)?.quantity).toBe(1);
  expect((await removeFromGroup(code, asha, mine.id)).items.map((i) => i.dish_id)).toEqual([hosts.id]);
  expect((await viewGroup(code, host)).mine).toEqual([hosts.id]);
  expect((await removeFromGroup(code, host, hosts.id)).items).toEqual([]);
});

test("a new link doesn't cut off friends using the old one", async () => {
  const host = await newUser();
  const old = await shareCart(host);
  await shareCart(host);
  expect((await viewGroup(old, host)).isHost).toBe(true);
  await expect(viewGroup("not-a-real-code", host)).rejects.toEqual(fails("GROUP_EXPIRED"));
});

test("a friend can take back portions they added to the host's own line, and no more", async () => {
  const host = await newUser({ diet: "veg", city: "Delhi" });
  const friend = await newUser({ diet: "veg", city: "Delhi" });
  const code = await shareCart(host);
  const dish = pick("Delhi", (d) => d.veg_type === "veg" && d.allergens.length === 0);

  await addToCart(host, dish.id, 1);
  await addToGroup(code, friend, dish.id, 2);
  const view = await viewGroup(code, friend);
  expect(view.mine).toEqual([dish.id]);
  expect(view.cart.items[0]).toMatchObject({ quantity: 3, added_by: friend.name.split(" ")[0] });

  await removeFromGroup(code, friend, dish.id);
  expect((await removeFromGroup(code, friend, dish.id)).items[0].quantity).toBe(1);
  await expect(removeFromGroup(code, friend, dish.id)).rejects.toEqual(fails("NOT_YOURS"));
  expect((await viewGroup(code, friend)).mine).toEqual([]);
});
