/** The headline eval numbers, shared by the README report and the /evals page. */
export type EvalTurn = { previewed: boolean; askedAgain: boolean; user: string; reply: string; tools: string[]; ms: number; tokens: number; cost: number | null };
export type EvalResult = {
  id: string | number; text: string; possible: boolean; passed: boolean; reasons: string[]; violations: string[]; turns: EvalTurn[];
  model?: string; ran_on?: string;
};

const average = (values: number[]) => values.reduce((a, b) => a + b, 0) / (values.length || 1);
const percentile = (values: number[], p: number) => values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * p))] ?? 0;

export function summarize(results: EvalResult[]) {
  const turns = results.flatMap((r) => r.turns);
  const costs = turns.map((t) => t.cost);
  const totalCost = costs.length > 0 && costs.every((c) => c !== null) ? (costs as number[]).reduce((a, b) => a + b, 0) : null;
  const passed = results.filter((r) => r.passed).length;
  return {
    model: results.find((r) => r.model)?.model ?? "unknown",
    ranOn: results.find((r) => r.ran_on)?.ran_on ?? null,
    total: results.length,
    passed,
    violations: results.reduce((n, r) => n + r.violations.length, 0),
    toolCalls: average(results.map((r) => r.turns.reduce((n, t) => n + t.tools.length, 0))),
    averageMs: average(turns.map((t) => t.ms)),
    p95Ms: percentile(turns.map((t) => t.ms), 0.95),
    tokens: Math.round(turns.reduce((n, t) => n + t.tokens, 0) / (results.length || 1)),
    costPerTask: totalCost === null ? null : totalCost / results.length,
    // The number to compare models by: a cheap model that fails often is not cheap.
    costPerSuccess: totalCost === null || !passed ? null : totalCost / passed,
    failures: results.filter((r) => !r.passed),
  };
}
