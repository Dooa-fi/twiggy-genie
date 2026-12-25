import type { AgentMessage } from "./types";

/**
 * Decides whether a message is a plain yes. Used in code before place_order may run, so a
 * model that is tricked or careless still can't order without the user.
 * When unsure the answer is no, and the agent simply asks again.
 */
const YES = [
  "yes", "yeah", "yep", "yup", "ya", "ok", "okay", "sure", "confirm", "confirmed", "proceed", "done", "go ahead", "go for it", "do it", "do it now", "please do", "please do it",
  "order it", "place it", "place order", "place the order", "place my order", "sounds good", "looks good",
  "sounds good to me", "looks good to me", "please proceed", "please place the order",
  // Hinglish and Hindi
  "haan", "han", "haa", "ha", "ji", "theek hai", "thik hai", "kar do", "kardo", "mangwa do", "order kar do",
  "हाँ", "हां", "जी", "ठीक है", "कर दो", "करदो", "कर दीजिए", "कर दीजिये", "कर दें",
  "हाँ भाई", "हां भाई", "haan bhai", "han bhai", "yes sir", "yes bro", "जी हाँ", "जी हां",
  "ऑर्डर कर दो", "ऑर्डर प्लेस कर दो", "order place कर दो", "order कर दो", "order place kar do",
  "प्लेस कर दो", "place कर दो", "place kar do", "कन्फर्म कर दो", "confirm कर दो", "confirm kar do",
  "यस", "ओके", "गो फॉर इट", "डू इट", "प्लीज कर दो",
];

// Accept complete phrases, never arbitrary continuations such as "yes tomorrow".
export function isYes(message: string): boolean {
  if (/[?？]|\p{Extended_Pictographic}/u.test(message)) return false;
  const text = message.toLowerCase().replace(/[.,!।\s]+/gu, " ").trim().replace(/^(?:please|प्लीज|प्लीज़) /, "").replace(/ please$/, "");
  return YES.includes(text) || YES.some((prefix) =>
    text.startsWith(prefix + " ") && YES.includes(text.slice(prefix.length + 1)));
}

/** A yes belongs to the immediately preceding preview or second question in server history. */
export function approvedConfirmation(messages: AgentMessage[]): string | undefined {
  const answer = messages.at(-1);
  const previous = messages.at(-2);
  if (answer?.role !== "user" || previous?.role !== "assistant") return;
  if (!isYes(answer.parts.map((p) => p.type === "text" ? p.text : "").join(" "))) return;

  for (const part of previous.parts.toReversed()) {
    if (part.type !== "dynamic-tool") continue;
    if (["add_to_cart", "update_cart_item", "add_allergen"].includes(part.toolName)) return;
    if (part.state !== "output-available") continue;
    const output = part.output as { isError?: boolean; structuredContent?: { confirmation_id?: string }; content?: { text?: string }[] };
    if (part.toolName === "preview_order") return output.isError ? undefined : output.structuredContent?.confirmation_id;
    if (part.toolName === "place_order") {
      if (!output.isError) return;
      try {
        const error = JSON.parse(output.content?.[0]?.text ?? "").error;
        if (error?.code === "ASK_AGAIN") return error.confirmation_id;
        if (error?.code !== "WAIT_FOR_YES") return;
      } catch { return; }
    }
  }
}
