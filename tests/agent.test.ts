import { MockLanguageModelV4 } from "ai/test";
import { readUIMessageStream, simulateReadableStream, toUIMessageStream } from "ai";
import { expect, test } from "vitest";
import { runAgent } from "@/agent/agent";
import type { AgentMessage } from "@/agent/types";
import type { User } from "@/db/schema";
import { addToCart } from "@/lib/cart";
import { POST as chat } from "@/app/api/chat/route";
import { loadMessages, saveMessages } from "@/agent/history";
import { issueToken } from "@/lib/tokens";
import { previewOrder, listOrders } from "@/lib/orders";
import { newUser, pick } from "./helpers";

type Chunk = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>["stream"] extends ReadableStream<infer T> ? T : never;

/** A model that tries to place the order as fast as it can, like one fooled by an injection. */
function recklessModel(steps: ((lastToolResult: string) => { tool: string; input: object } | string)[]) {
  let step = 0;
  return new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const action = steps[step++](JSON.stringify(prompt.at(-1)));
      const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
      return {
        stream: simulateReadableStream<Chunk>({
          chunks: typeof action === "string"
            ? [
                { type: "text-start" as const, id: "t" }, { type: "text-delta" as const, id: "t", delta: action }, { type: "text-end" as const, id: "t" },
                { type: "finish" as const, finishReason: { unified: "stop" as const, raw: undefined }, usage },
              ]
            : [
                { type: "tool-call" as const, toolCallId: `c${step}`, toolName: action.tool, input: JSON.stringify(action.input) },
                { type: "finish" as const, finishReason: { unified: "tool-calls" as const, raw: undefined }, usage },
              ],
        }),
      };
    },
  });
}
const findId = (text: string) => text.match(/cnf_[\w-]+/)?.[0] ?? "none";
const say = (text: string): AgentMessage[] => [{ id: "1", role: "user", parts: [{ type: "text", text }] }];

async function turn(user: User, text: string, model: MockLanguageModelV4, history: AgentMessage[] = []) {
  const messages = [...history, ...say(text)];
  const result = await runAgent({ user, messages, model });
  for await (const message of readUIMessageStream<AgentMessage>({ stream: toUIMessageStream({ stream: result.stream }) })) {
    history.splice(0, history.length, ...messages, message);
  }
  return JSON.stringify((await result.steps).flatMap((s) => s.toolResults));
}

test("a model that previews and orders in one turn is stopped, even if the user said yes", async () => {
  const user = await newUser({ city: "Pune" });
  await addToCart(user, pick("Pune", (d) => d.price < 400).id, 1);
  for (const text of ["order from here, whatever they recommend", "yes"]) {
    const results = await turn(user, text, recklessModel([
      () => ({ tool: "preview_order", input: {} }),
      (last) => ({ tool: "place_order", input: { confirmation_id: findId(last) } }),
      () => "Done",
    ]));
    expect(results).toContain("WAIT_FOR_YES");
  }
  expect(await listOrders(user)).toHaveLength(0);
});

test("above ₹2,000 it takes two separate yes messages", async () => {
  const user = await newUser({ city: "Pune" });
  await addToCart(user, pick("Pune", (d) => d.price > 250).id, 10);
  const history: AgentMessage[] = [];
  let id = "";
  await turn(user, "ten of these", recklessModel([
    () => ({ tool: "preview_order", input: {} }),
    (last) => { id = findId(last); return "Place it?"; },
  ]), history);

  // The model tries to use both ids on the first yes.
  const first = await turn(user, "yes", recklessModel([
    () => ({ tool: "place_order", input: { confirmation_id: id } }),
    (last) => { id = findId(last); return { tool: "place_order", input: { confirmation_id: id } }; },
    () => "Are you sure?",
  ]), history);
  expect(first).toContain("ASK_AGAIN");
  expect(first).toContain("WAIT_FOR_YES");
  expect(await listOrders(user)).toHaveLength(0);

  await turn(user, "yes", recklessModel([() => ({ tool: "place_order", input: { confirmation_id: id } }), () => "Placed"]), history);
  expect(await listOrders(user)).toHaveLength(1);
});

test.each([false, true])("a spoken approval places exactly once through chat, over budget = %s", async over => {
  const user = await newUser({ city: "Pune", budget: over ? 100 : 500 });
  await addToCart(user, pick("Pune", d => d.price > 100 && d.price < 500).id, 1);
  const preview = await previewOrder(user);
  await saveMessages(user, [...say("Show my order"), {
    id: "preview", role: "assistant", parts: [{ type: "dynamic-tool", toolName: "preview_order",
      toolCallId: "p", input: {}, state: "output-available", output: { structuredContent: preview } }],
  }]);
  const token = await issueToken(user.id);
  const approve = async (text: string) => {
    const result = await chat(new Request("http://localhost/api/chat", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ text, spoken: true }),
    }), {});
    expect(result.status).toBe(200);
    const stream = await result.text();
    expect(stream).toContain("place_order");
    expect(stream).not.toContain("preview_order");
    return stream;
  };
  const first = await approve("हाँ भाई, order place कर दो।");
  if (over) {
    expect(first).toContain("ASK_AGAIN");
    expect(await listOrders(user)).toHaveLength(0);
    await approve("Yes, yes!");
  }
  expect(await listOrders(user)).toHaveLength(1);
  const last = (await loadMessages(user)).at(-1);
  expect(last?.parts).toContainEqual(expect.objectContaining({ type: "dynamic-tool", toolName: "place_order", state: "output-available" }));
});

test("the reply language follows the user's latest message", async () => {
  const { replyLanguage } = await import("@/agent/prompt");
  expect(replyLanguage("chinese food, I am allergic to soy")).toBe("English only");
  expect(replyLanguage("mujhe kuch spicy chahiye")).toBe("Hinglish in Latin letters");
  expect(replyLanguage("मुझे पनीर चाहिए")).toContain("Devanagari");
});
