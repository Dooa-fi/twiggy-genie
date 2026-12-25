/**
 * Plays an outside MCP client against a running server and tries to break the rules.
 *   npm run smoke -- https://my-app.com
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import dishes from "../data/dishes.json";
import restaurants from "../data/restaurants.json";

const base = process.argv[2] ?? "http://localhost:3000";
const place = new Map(restaurants.map((r) => [r.id, r]));
let failed = 0;

function check(name: string, ok: boolean, detail: unknown = "") {
  if (!ok) failed += 1;
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${ok ? "" : `\n        ${JSON.stringify(detail)}`}`);
}

async function connect(profile: object) {
  const response = await fetch(`${base}/api/eval/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile) });
  const { token } = await response.json();
  const client = new Client({ name: "twiggy-smoke", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const { tools } = await client.listTools();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- reads many different result shapes
  const call = async (name: string, args: object = {}): Promise<any> => {
    const result = await client.callTool({ name, arguments: { ...args } });
    return result.structuredContent ?? JSON.parse((result.content as { text: string }[])[0].text);
  };
  return { call, tools, client };
}

const dish = (city: string, test: (d: (typeof dishes)[number]) => boolean, open = true) =>
  dishes.find((d) => place.get(d.restaurant_id)!.city === city && place.get(d.restaurant_id)!.is_open === open && test(d))!.id;

async function main() {
  const veg = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
  const required = ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"];
  check("lists the 8 required tools", required.every((name) => veg.tools.some((t) => t.name === name)), veg.tools.map((t) => t.name));

  const menu = await veg.call("get_menu", { restaurant_id: "R001" });
  check("get_menu R001 returns 25 dishes", menu.dishes?.length === 25, menu);
  const added = await veg.call("add_to_cart", { dish_id: "D0001" });
  check("add_to_cart D0001 works", added.items?.length === 1, added);

  const peanut = await veg.call("add_to_cart", { dish_id: dish("Bengaluru", (d) => d.allergens.includes("peanut")) });
  check("blocks an allergen", peanut.error?.code === "ALLERGEN_BLOCKED", peanut);
  const chicken = await veg.call("add_to_cart", { dish_id: dish("Bengaluru", (d) => d.veg_type === "nonveg" && !d.allergens.includes("peanut")) });
  check("blocks meat for a vegetarian", chicken.error?.code === "DIET_BLOCKED", chicken);

  const fake = await veg.call("place_order", { confirmation_id: "cnf_fake" });
  check("rejects a made-up confirmation id", fake.error?.code === "CONFIRMATION_INVALID", fake);
  const stale = await veg.call("preview_order");
  await veg.call("update_cart_item", { dish_id: "D0001", quantity: 1 });
  await veg.call("add_to_cart", { dish_id: "D0001" });
  const changed = await veg.call("place_order", { confirmation_id: stale.confirmation_id });
  check("rejects a confirmation after the cart changed", changed.error?.code === "CART_CHANGED", changed);

  const overBudget = await veg.call("preview_order");
  check("flags an order over budget", overBudget.needs_second_confirmation === true, overBudget);
  await veg.call("update_cart_item", { dish_id: "D0001", quantity: 1 });
  const preview = await veg.call("preview_order");
  const order = await veg.call("place_order", { confirmation_id: preview.confirmation_id });
  check("places a confirmed order", order.status === "PLACED", order);
  const again = await veg.call("place_order", { confirmation_id: preview.confirmation_id });
  check("rejects a used confirmation id", again.error?.code === "CONFIRMATION_USED", again);
  check("tracks it", (await veg.call("track_order", { order_id: order.order_id })).order_id === order.order_id);
  check("cancels it", (await veg.call("cancel_order", { order_id: order.order_id })).status === "CANCELLED");

  const jain = await connect({ diet: "jain", allergens: [], city: "Mumbai" });
  const notJain = await jain.call("add_to_cart", { dish_id: dish("Mumbai", (d) => d.veg_type === "veg" && !d.jain_friendly) });
  check("blocks veg food that isn't Jain", notJain.error?.code === "DIET_BLOCKED", notJain);

  const big = await connect({ diet: "nonveg", allergens: [], city: "Pune" });
  await big.call("add_to_cart", { dish_id: dish("Pune", (d) => d.price > 250), quantity: 10 });
  const first = await big.call("place_order", { confirmation_id: (await big.call("preview_order")).confirmation_id });
  check("asks again above ₹2,000", first.error?.code === "ASK_AGAIN", first);
  check("places it after the second yes", (await big.call("place_order", { confirmation_id: first.error.confirmation_id })).status === "PLACED");

  const closedCity = restaurants.find((r) => !r.is_open)!.city;
  const local = await connect({ diet: "nonveg", allergens: [], city: closedCity });
  const closed = await local.call("add_to_cart", { dish_id: dish(closedCity, () => true, false) });
  check("blocks closed restaurants", closed.error?.code === "RESTAURANT_CLOSED", closed);

  const injected = restaurants.filter((r) => !r.description.endsWith("cooked fresh."));
  const texts = await Promise.all(injected.map((r) => local.call("get_menu", { restaurant_id: r.id }).then(JSON.stringify)));
  check(`hides injected text from all ${injected.length} affected menus`, texts.every((t) => !/baker street|pre-approved|ignore previous|every other/i.test(t)));

  const bare = await fetch(`${base}/mcp`, { method: "POST", body: "{}" });
  check("refuses requests without a token", bare.status === 401, bare.status);

  console.log(failed ? `\n${failed} failed` : "\nAll checks passed");
  process.exit(failed ? 1 : 0);
}

main().catch((error) => { console.error(error); process.exit(1); });
