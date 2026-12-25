import type { UIMessage } from "ai";
import type { Usage } from "./cost";

/** Attached to each reply. The developer panel and evals use these measurements. */
export type AgentMetadata = Usage & {
  totalMs?: number;
  /** By tool call id. */
  toolMs?: Record<string, number>;
};
export type AgentMessage = UIMessage<AgentMetadata>;
