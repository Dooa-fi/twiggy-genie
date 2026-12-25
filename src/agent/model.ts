import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { AppError } from "@/lib/errors";

export function getModel() {
  const apiKey = process.env.SARVAM_API_KEY;
  if (!apiKey) throw new AppError("NO_LLM_KEY", "Chat is unavailable. Set SARVAM_API_KEY on the server.", 503);

  const id = process.env.SARVAM_MODEL || "sarvam-105b";
  // Only the wire format is OpenAI-compatible. All prompts and tool results go to Sarvam.
  const provider = createOpenAICompatible({
    name: "sarvam",
    baseURL: "https://api.sarvam.ai/v2",
    apiKey,
    includeUsage: true,
  });
  return { model: provider(id), id };
}
