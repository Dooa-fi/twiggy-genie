import { streamText, tool } from "ai";
import { afterEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { getModel } from "@/agent/model";
import { chatCosts, costInRupees } from "@/agent/cost";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test("the chat adapter sends typed tools and receives streamed usage from Token Factory", async () => {
  vi.stubEnv("SARVAM_API_KEY", "fixture");
  vi.stubEnv("SARVAM_MODEL", "");
  const mock = vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe("https://api.sarvam.ai/v2/chat/completions");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer fixture");
    const data = JSON.parse(String(init.body));
    expect(data).toMatchObject({ model: "sarvam-105b", stream: true, stream_options: { include_usage: true } });
    expect(data.tools[0].function.name).toBe("view_cart");
    const chunks = [
      { choices: [{ index: 0, delta: { role: "assistant", content: "Hello" }, finish_reason: null }] },
      { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
      { choices: [], usage: { prompt_tokens: 100, completion_tokens: 12, total_tokens: 112 } },
    ];
    return new Response(chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n", {
      headers: { "content-type": "text/event-stream" },
    });
  });
  vi.stubGlobal("fetch", mock);
  const result = streamText({
    model: getModel().model, prompt: "Hi", maxRetries: 0,
    tools: { view_cart: tool({ inputSchema: z.object({}), execute: async () => ({ total: 0 }) }) },
  });
  expect(await result.text).toBe("Hello");
  expect(await result.totalUsage).toMatchObject({ inputTokens: 100, outputTokens: 12 });
  expect(mock).toHaveBeenCalledOnce();
});

test("missing provider settings fail before any paid call", () => {
  vi.stubEnv("SARVAM_API_KEY", "");
  expect(() => getModel()).toThrow(/SARVAM_API_KEY/);
});

test("cache hits use INR rates and missing usage stays unknown", () => {
  const model = "sarvam-105b";
  expect(costInRupees({ model, inputTokens: 1e6, outputTokens: 1e6, cachedInputTokens: 500000 })).toBe(30.125);
  expect(costInRupees({ model })).toBeNull();
  expect(costInRupees({ model: "unknown", inputTokens: 100, outputTokens: 20 })).toBeNull();
});

test("an older unpriced reply keeps the total unknown without hiding the latest cost", () => {
  const reply = { model: "sarvam-105b", inputTokens: 10000, outputTokens: 1000 };
  expect(chatCosts([{}, reply])).toEqual({ latest: 0.125, priced: 1, subtotal: 0.125, total: null });
  expect(chatCosts([reply, reply])).toEqual({ latest: 0.125, priced: 2, subtotal: 0.25, total: 0.25 });
  expect(chatCosts([{}])).toEqual({ latest: null, priced: 0, subtotal: null, total: null });
});
