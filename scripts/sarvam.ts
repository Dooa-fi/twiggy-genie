import { config } from "dotenv";
import { generateText } from "ai";
import { getModel } from "../src/agent/model";

config({ path: [".env.local", ".env"], quiet: true });
try {
  const { model, id } = getModel();
  const { text } = await generateText({
    model, prompt: "Reply with exactly: Twiggy Genie is ready.",
    maxOutputTokens: 256, maxRetries: 0, abortSignal: AbortSignal.timeout(30_000),
  });
  if (!text.trim()) throw new Error("Empty reply");
  console.log(id, text.trim());
} catch (error) {
  // Do not dump SDK errors, which may contain request data.
  const e = error as { statusCode?: number; code?: string; cause?: { code?: string; cause?: { code?: string } } };
  const code = e.statusCode ?? e.code ?? e.cause?.cause?.code ?? e.cause?.code;
  const hints: Record<string, string> = {
    NO_LLM_KEY: "Set SARVAM_API_KEY in .env. An existing shell variable or .env.local takes priority.",
    ENOTFOUND: "Could not resolve api.sarvam.ai. Check network access and DNS. The key was not verified.",
    EAI_AGAIN: "DNS lookup failed temporarily. Retry when the network is available.",
    EPERM: "The system blocked the connection. Check network permissions.",
    401: "Check SARVAM_API_KEY in .env and any overrides in .env.local or your shell.",
    403: "Check SARVAM_API_KEY and your access to the configured Token Factory model.",
    402: "Check the balance in your Sarvam account.",
    429: "Sarvam limited this request. Check your quota and retry later.",
  };
  console.error("Sarvam request failed", code ?? "without a response", hints[code ?? ""] ?? "");
  process.exitCode = 1;
}
