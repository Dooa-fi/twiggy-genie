export type Usage = { model?: string; inputTokens?: number; cachedInputTokens?: number; outputTokens?: number };

// INR per million tokens through Dec 2026. https://docs.sarvam.ai/api/getting-started/pricing
const rates = new Map<string, [input: number, cached: number, output: number]>([
  ["sarvam-105b", [10, 0.25, 25]],
  ["sarvam-105b-conversations", [10, 0.25, 25]],
  ["deepseekv4.1-flash-1214", [14, 0.25, 55]],
  ["deepseekv4.1-flash-1017", [14, 0.25, 55]],
]);

export function costInRupees({ model, inputTokens, cachedInputTokens = 0, outputTokens }: Usage): number | null {
  const prices = rates.get(model ?? "");
  if (!prices || inputTokens == null || outputTokens == null) return null;
  const [input, cached, output] = prices;
  const hits = Math.min(cachedInputTokens, inputTokens);
  return ((inputTokens - hits) * input + hits * cached + outputTokens * output) / 1_000_000;
}

/** Older conversations can include turns from providers with no known price. */
export function chatCosts(replies: Usage[]) {
  const costs = replies.map(costInRupees);
  const known = costs.filter((cost) => cost !== null);
  const subtotal = known.length ? known.reduce((sum, cost) => sum + cost, 0) : null;
  return {
    latest: costs.at(-1) ?? null,
    priced: known.length,
    subtotal,
    total: known.length === costs.length ? subtotal : null,
  };
}
