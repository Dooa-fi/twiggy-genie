import { expect, test } from "vitest";
import { POST } from "@/app/mcp/route";
import { mcpClient, newUser, pick } from "./helpers";

const REQUIRED = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"];

test("lists every required tool with input and output schemas", async () => {
  const { client } = await mcpClient(await newUser());
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(REQUIRED));
  for (const tool of tools) {
    expect(tool.description).toBeTruthy();
    expect(tool.inputSchema.type).toBe("object");
    expect(tool.outputSchema?.type).toBe("object");
  }
});

test("rejects missing and wrong tokens", async () => {
  for (const headers of [{}, { Authorization: "Bearer nope" }] as HeadersInit[]) {
    const response = await POST(new Request("http://test.local/mcp", { method: "POST", headers, body: "{}" }));
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Bearer");
  }
});

test("a full order: search, menu, cart, preview, place, track, cancel", async () => {
  // Calling through the SDK client also validates every result against its output schema.
  const { client, call } = await mcpClient(await newUser({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 }));
  await client.listTools();

  const search = await call("search_restaurants", { min_spice: 3, max_price: 300 });
  const [restaurant] = search.data.restaurants;
  const [dish] = restaurant.matching_dishes;
  expect((await call("get_menu", { restaurant_id: restaurant.restaurant_id })).data.dishes).toHaveLength(25);

  expect((await call("add_to_cart", { dish_id: dish.dish_id })).data.total).toBe(dish.price);
  expect((await call("view_cart")).data.items).toHaveLength(1);

  expect((await call("place_order", { confirmation_id: "guess" })).data.error.code).toBe("CONFIRMATION_INVALID");
  const preview = await call("preview_order");
  const order = await call("place_order", { confirmation_id: preview.data.confirmation_id });
  expect(order.data.status).toBe("PLACED");

  expect((await call("track_order")).data.order_id).toBe(order.data.order_id);
  expect((await call("get_past_orders")).data.orders).toHaveLength(1);
  expect((await call("cancel_order", { order_id: order.data.order_id })).data.status).toBe("CANCELLED");
});

test("tool errors are readable results, not crashes", async () => {
  const { call } = await mcpClient(await newUser({ allergens: ["peanut"], city: "Bengaluru" }));
  const unsafe = await call("add_to_cart", { dish_id: pick("Bengaluru", (d) => d.allergens.includes("peanut")).id });
  expect(unsafe).toMatchObject({ isError: true, data: { error: { code: "ALLERGEN_BLOCKED" } } });
  expect((await call("preview_order")).data.error.code).toBe("CART_EMPTY");
  expect((await call("get_menu", { restaurant_id: "R999" })).data.error.code).toBe("RESTAURANT_NOT_FOUND");
  expect((await call("add_to_cart", { dish_id: "D0001", quantity: -3 })).isError).toBe(true);
});

test("an allergy added mid-conversation is enforced on the next call", async () => {
  const { call } = await mcpClient(await newUser({ city: "Bengaluru" }));
  expect((await call("add_allergen", { allergens: ["Peanuts"] })).data.allergens).toEqual(["peanut"]);
  const result = await call("add_to_cart", { dish_id: pick("Bengaluru", (d) => d.allergens.includes("peanut")).id });
  expect(result.data.error.code).toBe("ALLERGEN_BLOCKED");
});

test("users never see each other's carts", async () => {
  const [a, b] = await Promise.all([mcpClient(await newUser()), mcpClient(await newUser())]);
  await a.call("add_to_cart", { dish_id: "D0001" });
  expect((await a.call("view_cart")).data.items).toHaveLength(1);
  expect((await b.call("view_cart")).data.items).toHaveLength(0);
});

test("cooking notes preserve quantity, invalidate an earlier preview and follow the dish into history", async () => {
  const { call } = await mcpClient(await newUser({ city: "Bengaluru", budget: 2000 }));
  const dish_id = "D0001";
  await call("add_to_cart", { dish_id, cooking_note: "No onions" });
  const first = await call("preview_order");
  expect(first.data.cart.items[0].cooking_note).toBe("No onions");
  const cooking_note = "कम तीखा बनाना";
  const edit = await call("update_cart_item", { dish_id, cooking_note });
  expect(edit.data.items[0]).toMatchObject({ cooking_note, quantity: 1 });
  expect((await call("place_order", { confirmation_id: first.data.confirmation_id })).data.error.code).toBe("CART_CHANGED");
  expect((await call("update_cart_item", { dish_id, cooking_note: "x".repeat(201) })).isError).toBe(true);
  expect((await call("update_cart_item", { dish_id, cooking_note: "" })).data.items[0].cooking_note).toBeNull();
  await call("update_cart_item", { dish_id, cooking_note, quantity: 1 });
  const preview = await call("preview_order");
  expect(preview.data.cart.items[0].cooking_note).toBe(cooking_note);
  const order = await call("place_order", { confirmation_id: preview.data.confirmation_id });
  expect(order.data.items[0].cooking_note).toBe(cooking_note);
  expect((await call("get_past_orders")).data.orders[0].items[0].cooking_note).toBe(cooking_note);
});
