import { eq } from "drizzle-orm";
import { db, type Db } from "@/db";
import { chats, type User } from "@/db/schema";
import type { AgentMessage } from "./types";

const KEEP_MESSAGES = 40;

/** History lives on the server, so the browser can't rewrite what the agent or the tools said. */
export async function loadMessages(user: User, store: Db = db): Promise<AgentMessage[]> {
  const [chat] = await store.select().from(chats).where(eq(chats.userId, user.id));
  return (chat?.messages ?? []) as AgentMessage[];
}

// A model sometimes leaks the opening brace of a tool call as its reply. It means nothing and
// would be sent back to the model on every later turn.
const stray = (part: AgentMessage["parts"][number]) => part.type === "text" && /^[\s{}[\]"]+$/.test(part.text) && part.text.trim() !== "";

export async function saveMessages(user: User, all: AgentMessage[], store: Db = db) {
  const messages = all.slice(-KEEP_MESSAGES).map((m) => m.parts.some(stray) ? { ...m, parts: m.parts.filter((p) => !stray(p)) } : m);
  await store.insert(chats).values({ userId: user.id, messages })
    .onConflictDoUpdate({ target: chats.userId, set: { messages } });
}
