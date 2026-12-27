import { createMCPClient } from "@ai-sdk/mcp";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { convertToModelMessages, isStepCount, pruneMessages, streamText, type LanguageModel, type ToolSet } from "ai";
import type { User } from "@/db/schema";
import { getCart } from "@/lib/cart";
import { getUsual } from "@/lib/orders";
import { createMcpServer } from "@/mcp/server";
import { approvedConfirmation } from "./consent";
import { buildPrompt } from "./prompt";
import type { AgentMessage } from "./types";

const MAX_STEPS = 12;

/**
 * The rule behind "waits for yes": place_order runs only if the user's latest message is a yes
 * and nothing was previewed after it. A second ask (ASK_AGAIN) also counts as a new question,
 * so an order above ₹2,000 always takes two separate yes messages.
 */
function requireConsent(tools: ToolSet, messages: AgentMessage[]): ToolSet {
  const approvedId = approvedConfirmation(messages);
  let askedThisTurn = false;

  const preview = tools.preview_order;
  const place = tools.place_order;
  return {
    ...tools,
    preview_order: {
      ...preview,
      execute: async (input, options) => {
        askedThisTurn = true;
        return preview.execute!(input, options);
      },
    },
    place_order: {
      ...place,
      execute: async (input, options) => {
        if (!approvedId || askedThisTurn || (input as { confirmation_id?: string }).confirmation_id !== approvedId) {
          const error = { code: "WAIT_FOR_YES", message: "Not placed. Show the user the preview and wait for their next message to say yes." };
          return { isError: true, content: [{ type: "text", text: JSON.stringify({ error }) }] };
        }
        askedThisTurn = true;
        return place.execute!(input, options);
      },
    },
  } as ToolSet;
}

export async function connectCommerce(user: User) {
  // Same server and protocol as /mcp, connected in memory to save a network round trip per call.
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(user).connect(serverSide);
  return createMCPClient({ transport: clientSide });
}

type Turn = { user: User; messages: AgentMessage[]; model: LanguageModel; signal?: AbortSignal; spoken?: boolean };

/** Runs one turn of the conversation. The agent gets its tools from the same MCP server as everyone else. */
export async function runAgent({ user, messages, model, signal, spoken = false }: Turn) {
  const mcp = await connectCommerce(user);
  const [mcpTools, cart, usual] = await Promise.all([mcp.tools(), getCart(user), getUsual(user)]);
  const tools = mcpTools as ToolSet;
  const utterance = spoken ? messages.at(-1)?.parts.map(p => p.type === "text" ? p.text : "").join(" ")
    .toLowerCase().replace(/[.,!।\s]+/gu, " ").trim() : "";
  const declined = /^(no|no thanks|no thank you|nope|nah|nahi|nahin|नहीं|नही|मत करो)$/.test(utterance ?? "");

  return streamText({
    model,
    instructions: buildPrompt({ user, cart, usual, spoken, latest: messages.findLast((m) => m.role === "user")?.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ") }),
    maxOutputTokens: 3072,
    // Keep recent tool results for edits. Older menus are expensive and may be stale.
    messages: pruneMessages({
      messages: await convertToModelMessages(messages, { tools }),
      reasoning: "all",
      toolCalls: "before-last-8-messages",
    }),
    tools: requireConsent(tools, messages),
    // Spoken cart edits and kitchen requests need a fresh preview before asking for consent.
    prepareStep: ({ steps }) => {
      if (declined || (spoken && steps.at(-1)?.toolResults.some(r => r.toolName === "preview_order" || r.toolName === "place_order"))) return { toolChoice: "none" };
      const edited = steps.at(-1)?.toolResults.some(({ toolName, input, output }) =>
        (toolName === "update_cart_item" || toolName === "add_to_cart") &&
        (spoken || typeof (input as { cooking_note?: unknown })?.cooking_note === "string") &&
        (input as { quantity?: number })?.quantity !== 0 &&
        !(output as { isError?: boolean })?.isError);
      return edited ? { toolChoice: { type: "tool", toolName: "preview_order" } } : {};
    },
    // Talk already builds its spoken summary from the validated preview snapshot.
    stopWhen: [isStepCount(MAX_STEPS), ({ steps }) => spoken && !!steps.at(-1)?.toolResults.some(
      r => r.toolName === "preview_order" && !!(r.output as { structuredContent?: { confirmation_id?: string } })?.structuredContent?.confirmation_id
    )],
    abortSignal: signal,
    maxRetries: 1,
    onEnd: () => mcp.close(),
    onError: ({ error }) => {
      // The provider's status and error text say why, and never include the prompt or key.
      const { statusCode, responseBody } = error as { statusCode?: number; responseBody?: string };
      console.error("Agent failed:", error instanceof Error ? error.name : "Unknown error", statusCode ?? "", responseBody?.slice(0, 300) ?? "");
      return mcp.close();
    },
    onAbort: () => mcp.close(),
  });
}
