import { expect, test } from "vitest";
import { voiceSettings, voiceTurn } from "@/agent/voice-agent";
import { pcm16 } from "@/components/voice/realtime";
import { listOrders } from "@/lib/orders";
import { newUser, pick } from "./helpers";

test("voice settings expose MCP tools without exposing an API key or asking the model for a checkout ID", async () => {
  const settings = await voiceSettings(await newUser());
  const tools = settings.agent.think.functions;
  expect(tools.map(t => t.name)).toContain("search_restaurants");
  expect(tools.find(t => t.name === "place_order")?.parameters.properties).toEqual({});
  expect(settings.audio.input.sample_rate).toBe(16000);
  expect(Array.from(pcm16(new Float32Array([-2, 0, 1])))).toEqual([-32767, 0, 32767]);
});

test("voice checkout rejects early approval and stale turns, then uses the server preview twice for a large order", async () => {
  const user = await newUser({ city: "Delhi", budget: 500 });
  const dish = pick("Delhi", d => d.price > 200);
  const say = async (text: string) => (await voiceTurn(user, { type: "user", text })).message!.id;
  const run = (turn: string, name: string, input = {}) =>
    voiceTurn(user, { type: "tool", id: crypto.randomUUID(), turn, name, input });
  const first = await say("Order ten portions");
  await run(first, "add_to_cart", { dish_id: dish.id, quantity: 10 });
  const preview = await run(first, "preview_order");
  expect(preview.content).toContain("needs_second_confirmation");
  expect(preview.content).not.toContain("confirmation_id");
  expect((await run(first, "place_order", { confirmation_id: "fake" })).content).toContain("WAIT_FOR_YES");
  const approval = await say("yes");
  await expect(run(first, "place_order")).rejects.toMatchObject({ code: "STALE_TURN" });
  expect((await run(approval, "place_order")).content).toContain("ASK_AGAIN");
  expect(await listOrders(user)).toHaveLength(0);
  const final = await say("go for it");
  expect((await run(final, "place_order")).content).toContain("order_id");
  expect(await listOrders(user)).toHaveLength(1);
});
