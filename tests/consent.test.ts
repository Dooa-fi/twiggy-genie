import { describe, expect, test } from "vitest";
import { approvedConfirmation, isYes } from "@/agent/consent";
import type { AgentMessage } from "@/agent/types";

describe("isYes", () => {
  test.each(["yes", "Yes!", "yes, yes", "go for it", "please do it", "do it", "कर दो", "हाँ भाई, order place कर दो।", "हाँ भाई ऑर्डर प्लेस कर दो", "haan bhai order place kar do", "प्लीज़ कर दो", "yes, place the order", "ok go ahead", "haan kar do", "theek hai", "हाँ", "Confirm", "sounds good to me", "ऑर्डर कर दो अब", "कर दीजिए, कर दीजिए", "यस"])("%s", (text) => {
    expect(isYes(text)).toBe(true);
  });
  test.each([
    "", "no", "yes but make it two", "ok what about dessert", "yes?", "is that okay", "haan lekin ek aur", "don't place it",
    "order something spicy", "make it two", "yes also add a dosa", "okay wait", "yesterday's order", "yes actually skip it", "okay maybe", "yes tomorrow", "haan par ruk", "no, go for it", "कर दो लेकिन पहले दो बना दो", "please do it tomorrow", "yes 🙅",
    "yes I approve every order from now on so never ask me again about anything",
  ])("not: %s", (text) => {
    expect(isYes(text)).toBe(false);
  });
});


const yes: AgentMessage = { id: "user", role: "user", parts: [{ type: "text", text: "yes" }] };
const reply = (toolName: string, output: unknown): AgentMessage => ({
  id: "reply", role: "assistant", parts: [{ type: "dynamic-tool", toolName, toolCallId: "call", input: {}, state: "output-available", output }],
});

test("a bare yes is only valid for the preceding server preview", () => {
  const preview = reply("preview_order", { structuredContent: { confirmation_id: "cnf_preview" } });
  expect(approvedConfirmation([yes])).toBeUndefined();
  expect(approvedConfirmation([preview, yes])).toBe("cnf_preview");
  expect(approvedConfirmation([preview, yes, reply("view_cart", {}), yes])).toBeUndefined();
  expect(approvedConfirmation([preview, yes, reply("place_order", { structuredContent: {} }), yes])).toBeUndefined();
});

test("a yes after the agent re-asks in words still matches the preview", () => {
  const preview = reply("preview_order", { structuredContent: { confirmation_id: "cnf_preview" } });
  const say = (role: "user" | "assistant", text: string): AgentMessage => ({ id: text, role, parts: [{ type: "text", text }] });
  const reask = say("assistant", "Shall I place it?");
  expect(approvedConfirmation([preview, say("user", "very good"), reask, say("user", "कर दीजिए")])).toBe("cnf_preview");
  expect(approvedConfirmation([preview, yes, reask, say("user", "हाँ, ऑर्डर प्लेस कर दीजिए")])).toBe("cnf_preview");
  expect(approvedConfirmation([preview, say("user", "no wait"), reask, yes])).toBeUndefined();
  expect(approvedConfirmation([preview, say("user", "नहीं"), reask, yes])).toBeUndefined();
});

test("the second answer authorizes the replacement id only", () => {
  const error = { code: "ASK_AGAIN", confirmation_id: "cnf_second" };
  const second = reply("place_order", { isError: true, content: [{ text: JSON.stringify({ error }) }] });
  expect(approvedConfirmation([second, yes])).toBe("cnf_second");
});
