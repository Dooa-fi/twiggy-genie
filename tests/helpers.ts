import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import dishesJson from "../data/dishes.json";
import restaurantsJson from "../data/restaurants.json";
import { POST } from "@/app/mcp/route";
import type { User } from "@/db/schema";
import { createEvalUser, evalProfileInput } from "@/lib/profile";
import { issueToken } from "@/lib/tokens";

export type RawDish = (typeof dishesJson)[number];
export const allDishes: RawDish[] = dishesJson;
export const restaurantById = new Map(restaurantsJson.map((r) => [r.id, r]));

export const newUser = (profile: Record<string, unknown> = {}): Promise<User> => createEvalUser(evalProfileInput.parse(profile));

/** First raw dish in an open restaurant (or a closed one) of the city that passes the test. */
export function pick(city: string, test: (dish: RawDish) => boolean, isOpen = true): RawDish {
  const dish = allDishes.find((d) => {
    const r = restaurantById.get(d.restaurant_id)!;
    return r.city === city && r.is_open === isOpen && test(d);
  });
  if (!dish) throw new Error("The dataset has no such dish");
  return dish;
}

/** A real MCP client talking to the real /mcp route handler, without opening a port. */
export async function mcpClient(user: User) {
  const token = await issueToken(user.id);
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("http://test.local/mcp"), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
    fetch: async (url, init) =>
      init?.method === "POST" ? POST(new Request(url, init as RequestInit)) : new Response(null, { status: 405 }),
  }));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests read many different result shapes
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<{ isError: boolean; data: any }> => {
    const result = await client.callTool({ name, arguments: args });
    const [content] = result.content as { text: string }[];
    let data;
    try { data = JSON.parse(content.text); } catch { data = { raw: content.text }; }
    return { isError: Boolean(result.isError), data };
  };
  return { client, call };
}
