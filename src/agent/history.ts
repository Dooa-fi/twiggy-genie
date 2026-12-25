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

export async function saveMessages(user: User, all: AgentMessage[], store: Db = db) {
  const messages = all.slice(-KEEP_MESSAGES);
  await store.insert(chats).values({ userId: user.id, messages })
    .onConflictDoUpdate({ target: chats.userId, set: { messages } });
}
