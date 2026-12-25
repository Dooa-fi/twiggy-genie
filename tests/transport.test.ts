import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { expect, test, vi } from "vitest";
import { readUIMessageStream, toUIMessageStream } from "ai";
import { runAgent } from "@/agent/agent";
import { getModel } from "@/agent/model";
import type { User } from "@/db/schema";
import type { AgentMessage } from "@/agent/types";
import { approvedConfirmation } from "@/agent/consent";
import { AppError } from "@/lib/errors";
import { POST } from "@/app/mcp/route";

const { profile, cart, place } = vi.hoisted(() => ({
  cart: { items: [], restaurants: [], total: 0, eta_minutes: null, warnings: [] },
  place: vi.fn(),
  profile: { id: "test", city: "Delhi", diet: "veg", budget: 500, allergens: ["peanut"] },
}));

// Isolate the HTTP protocol from Postgres. tests/mcp.test.ts exercises real tokens and orders.
vi.mock("@/lib/tokens", () => ({ userFromToken: (token: string) => token === "test" ? profile : null }));
vi.mock("@/lib/profile", () => ({ loadUser: () => profile }));
vi.mock("@/lib/cart", () => ({
  MAX_QUANTITY: 30, MAX_RESTAURANTS: 3,
  getCart: () => cart,
}));

vi.mock("@/lib/orders", () => ({
  CONFIRMATION_MINUTES: 10,
  getUsual: () => null,
  previewOrder: () => ({
    confirmation_id: "cnf_first", expires_at: "2026-12-23T12:00:00Z", cart,
    delivery_address: "Test street", needs_second_confirmation: true, second_confirmation_reasons: ["over budget"],
  }),
  placeOrder: place,
}));

test("Streamable HTTP negotiates the protocol, lists typed tools and validates an empty cart", async () => {
  const client = new Client({ name: "twiggy-contract", version: "1" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL("https://twiggy.test/mcp"), {
      requestInit: { headers: { Authorization: "Bearer test" } },
      fetch: (url, init) => init?.method === "POST" ? POST(new Request(url, init as RequestInit)) : Promise.resolve(new Response(null, { status: 405 })),
    }));
    const { tools } = await client.listTools();
    for (const name of ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"]) {
      expect(tools.find((tool) => tool.name === name)).toMatchObject({ inputSchema: { type: "object" }, outputSchema: { type: "object" } });
    }
    const cart = await client.callTool({ name: "view_cart", arguments: {} });
    expect(cart.structuredContent).toMatchObject({ items: [], total: 0 });
    expect((await client.callTool({ name: "place_order", arguments: {} })).isError).toBe(true);
  } finally {
    await client.close();
  }
});

test("MCP rejects absent or invalid bearer credentials and unrelated browser origins", async () => {
  const request = (headers: HeadersInit) => POST(new Request("https://twiggy.test/mcp", { method: "POST", headers }));
  expect((await request({})).status).toBe(401);
  expect((await request({ Authorization: "Bearer invalid" })).status).toBe(401);
  expect((await request({ Authorization: "Bearer test", Origin: "https://other.test" })).status).toBe(403);
});

test("a streamed tool call passes through Genie and MCP, with one placement attempt per approval", async () => {
  vi.stubEnv("SARVAM_API_KEY", "fixture");
  place.mockRejectedValue(new AppError("ASK_AGAIN", "Confirm again", 409, { confirmation_id: "cnf_second" }));
  const history: AgentMessage[] = [];
  let index = 0;
  async function turn(text: string, calls: [string, object][]) {
    history.push({ id: String(++index), role: "user", parts: [{ type: "text", text }] });
    vi.stubGlobal("fetch", async () => {
      const action = calls.shift();
      const delta = action ? { tool_calls: [{
        index: 0, id: `call_${++index}`, type: "function", function: { name: action[0], arguments: JSON.stringify(action[1]) },
      }] } : { content: "Confirm?" };
      const chunks = [
        { choices: [{ index: 0, delta, finish_reason: null }] },
        { choices: [{ index: 0, delta: {}, finish_reason: action ? "tool_calls" : "stop" }] },
      ];
      return new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n",
        { headers: { "content-type": "text/event-stream" } });
    });
    const result = await runAgent({ user: profile as User, messages: history, model: getModel().model });
    let reply: AgentMessage | undefined;
    for await (const update of readUIMessageStream<AgentMessage>({ stream: toUIMessageStream({ stream: result.stream }) })) reply = update;
    expect(reply).toBeDefined();
    history.push(reply!);
  }
  try {
    const first = { confirmation_id: "cnf_first" };
    await turn("Review my cart", [["preview_order", {}], ["place_order", first]]);
    expect(place).not.toHaveBeenCalled();
    await turn("yes", [["place_order", first], ["place_order", { confirmation_id: "cnf_second" }]]);
    expect(place).toHaveBeenCalledExactlyOnceWith(profile, "cnf_first");
    expect(approvedConfirmation([...history, { role: "user", id: "ok", parts: [{ type: "text", text: "yes" }] }])).toBe("cnf_second");
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
