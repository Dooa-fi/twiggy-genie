import type { TextStreamPart, ToolSet } from "ai";
import type { AgentMetadata } from "./types";

export function createTimer() {
  const started = Date.now();
  const toolStarted = new Map<string, number>();

  return (part: TextStreamPart<ToolSet>): AgentMetadata | undefined => {
    const now = Date.now();
    if (part.type === "tool-call") toolStarted.set(part.toolCallId, now);
    if (part.type === "tool-result" || part.type === "tool-error") {
      return { toolMs: { [part.toolCallId]: now - (toolStarted.get(part.toolCallId) ?? now) } };
    }
    if (part.type === "finish") return { totalMs: now - started };
  };
}
