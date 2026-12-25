import { createUIMessageStream, generateId } from "ai";
import type { User } from "@/db/schema";
import type { searchRestaurants } from "@/lib/search";
import { describeOptions, type voiceSearch } from "./voice-search";
import type { Order } from "@/lib/orders";
import { connectCommerce } from "./agent";
import { saveMessages } from "./history";
import type { AgentMessage } from "./types";

// Plain spoken checkout commands need no model round trip. Only an approved
// confirmation from server history can switch preview to placement.
export function wantsReview(text: string) {
  return /^(please )?(place (the |my )?order|order kar do|ऑर्डर कर दो|ऑर्डर प्लेस कर दो|checkout|review my cart)( please)?$/.test(
    text.toLowerCase().replace(/[.,!।\s]+/gu, " ").trim()
  );
}

type Action = { name: "search_restaurants"; search: NonNullable<ReturnType<typeof voiceSearch>> }
  | { name: "place_order"; confirmationId: string }
  | { name: "preview_order" };

export function directToolStream(user: User, messages: AgentMessage[], action: Action, signal: AbortSignal) {
  const hindi = messages.slice(-3).some(m => m.parts.some(p => p.type === "text" && /[\u0900-\u097f]|\b(haan|bhai|kar do|kardo)\b/i.test(p.text)));
  return createUIMessageStream<AgentMessage>({
    originalMessages: messages,
    async execute({ writer }) {
      const start = Date.now();
      const toolCallId = generateId();
      const input = action.name === "search_restaurants" ? action.search.filters
        : action.name === "place_order" ? { confirmation_id: action.confirmationId } : {};
      const tool = { toolName: action.name, toolCallId, dynamic: true };
      writer.write({ type: "start" });
      writer.write({ type: "start-step" });
      writer.write({ type: "tool-input-start", ...tool });
      writer.write({ type: "tool-input-available", ...tool, input });
      const client = await connectCommerce(user);
      try {
        signal.throwIfAborted();
        const output = await client.callTool({ name: tool.toolName, arguments: input });
        writer.write({ type: "tool-output-available", toolCallId, dynamic: true, output });
        let text: string;
        if (action.name === "search_restaurants") {
          text = output.isError ? "I couldn't check the menu. Please try again."
            : describeOptions(output.structuredContent as Awaited<ReturnType<typeof searchRestaurants>>, action.search.count);
        } else if (output.isError) {
          const first = Array.isArray(output.content) ? output.content[0] : undefined;
          const error = first?.type === "text" ? JSON.parse(first.text).error : undefined;
          if (error?.code === "CART_EMPTY") {
            text = hindi ? "कार्ट खाली है। क्या खाना चाहेंगे?" : "Your cart is empty. What would you like?";
          } else if (error?.code === "ASK_AGAIN") {
            text = hindi ? `कुल ₹${error.total} है, जो तय सीमा से ज़्यादा है। एक बार और कन्फर्म कर दें?`
              : `₹${error.total} is above the spending limit. Please confirm once more to place this order.`;
          } else {
            text = hindi ? "ऑर्डर नहीं हुआ। कार्ट दोबारा चेक कर लें।" : "I couldn't place that order. Please review your cart again.";
          }
        } else if (action.name === "preview_order") {
          // Talk reads the quantities, cooking notes, warnings and total from the tool result.
          text = hindi ? "ऑर्डर कर दूँ?" : "Shall I place this order?";
        } else {
          const order = output.structuredContent as Order & { other_orders: Order[] };
          const deliveries = [order, ...order.other_orders];
          const eta = Math.max(...deliveries.map(o => o.eta_minutes));
          const total = deliveries.reduce((sum, o) => sum + o.total, 0);
          text = hindi ? `हो गया! आपका ऑर्डर प्लेस हो गया है। कुल ₹${total} है और खाना लगभग ${eta} मिनट में आ जाएगा।`
            : `Done! Your order is confirmed for ₹${total}. Your food should arrive in about ${eta} minutes.`;
        }
        const id = generateId();
        writer.write({ type: "text-start", id });
        writer.write({ type: "text-delta", id, delta: text });
        writer.write({ type: "text-end", id });
        writer.write({ type: "finish-step" });
        const totalMs = Date.now() - start;
        writer.write({ type: "finish", messageMetadata: { totalMs, toolMs: { [toolCallId]: totalMs }, inputTokens: 0, outputTokens: 0 } });
      } finally {
        await client.close();
      }
    },
    onEnd: ({ messages: updated }) => saveMessages(user, updated),
    onError: () => action.name === "search_restaurants" ? "Menu unavailable. Please try again." : "I couldn't verify checkout. Check order history before retrying.",
  });
}
