import { createUIMessageStreamResponse, generateId, toUIMessageStream, type ToolSet } from "ai";
import { z } from "zod";
import { directToolStream, wantsReview } from "@/agent/direct-tools";
import { voiceSearch } from "@/agent/voice-search";
import { approvedConfirmation } from "@/agent/consent";
import { runAgent } from "@/agent/agent";
import { archiveChat, loadMessages, saveMessages } from "@/agent/history";
import { getModel } from "@/agent/model";
import { createTimer } from "@/agent/timer";
import type { AgentMessage } from "@/agent/types";
import { handle, readJson, requireUser } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const maxDuration = 120;

const input = z.object({
  text: z.string().trim().min(1).max(1000),
  /** True when the user is talking out loud, so the reply is written to be heard. */
  spoken: z.boolean().default(false),
});

export const GET = handle(async (request) => ({ messages: await loadMessages(await requireUser(request)) }));

export const DELETE = handle(async (request) => {
  await archiveChat(await requireUser(request));
  return { messages: [] };
});

/** One chat turn. The client sends only its new text; the rest of the history is loaded here. */
export const POST = handle(async (request) => {
  const user = await requireUser(request);
  const { text, spoken } = await readJson(request, input);
  await rateLimit(`chat-ip:${clientIp(request.headers)}`, 180, 600);
  await rateLimit(`chat:${user.id}`, 60, 600);

  const messages: AgentMessage[] = [
    ...(await loadMessages(user)),
    { id: generateId(), role: "user", parts: [{ type: "text", text }] },
  ];
  const confirmation = approvedConfirmation(messages);
  const search = spoken && messages.length === 1 && voiceSearch(text, user.budget);
  const action = confirmation ? { name: "place_order", confirmationId: confirmation } as const
    : search ? { name: "search_restaurants", search } as const
    : spoken && wantsReview(text) ? { name: "preview_order" } as const : undefined;
  if (action) return createUIMessageStreamResponse({ stream: directToolStream(user, messages, action, request.signal) });
  const { model, id: modelId } = getModel();
  const result = await runAgent({ user, messages, model, spoken, signal: request.signal });
  const time = createTimer();

  return createUIMessageStreamResponse({
    stream: toUIMessageStream<ToolSet, AgentMessage>({
      stream: result.stream,
      sendReasoning: false,
      originalMessages: messages,
      generateMessageId: generateId,
      messageMetadata: ({ part }) => part.type === "finish"
        ? {
            ...time(part),
            model: modelId,
            inputTokens: part.totalUsage.inputTokens,
            cachedInputTokens: part.totalUsage.inputTokenDetails?.cacheReadTokens,
            outputTokens: part.totalUsage.outputTokens,
          }
        : time(part),
      onEnd: ({ messages: updated }) => saveMessages(user, updated),
      onError: () => "Your agent lost its connection to the AI model. Your cart is safe. Try again in a moment.",
    }),
  });
});
