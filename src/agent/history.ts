import { and, desc, eq } from "drizzle-orm";
import { db, type Db } from "@/db";
import { chatArchives, chats, type User } from "@/db/schema";
import { AppError } from "@/lib/errors";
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

const KEEP_ARCHIVES = 30;

/**
 * Starts a new chat, or picks up an archived one. The current chat is kept, titled by its first
 * request, and the oldest beyond 30 are dropped. The chat row is locked, so two quick taps act once.
 */
export async function archiveChat(user: User, resume?: string) {
  return db.transaction(async (tx) => {
    await tx.insert(chats).values({ userId: user.id }).onConflictDoNothing();
    const [chat] = await tx.select().from(chats).where(eq(chats.userId, user.id)).for("update");
    let next: AgentMessage[] = [];
    if (resume) {
      const [archived] = await tx.delete(chatArchives).where(and(eq(chatArchives.id, resume), eq(chatArchives.userId, user.id))).returning();
      if (!archived) throw new AppError("CHAT_NOT_FOUND", "That chat isn't in your history.", 404);
      next = archived.messages as AgentMessage[];
    }
    const messages = chat.messages as AgentMessage[];
    const first = messages.find((m) => m.role === "user")?.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ").trim();
    if (first) {
      await tx.insert(chatArchives).values({ userId: user.id, title: first.length > 80 ? `${first.slice(0, 79)}…` : first, messages });
      const old = await tx.select({ id: chatArchives.id }).from(chatArchives).where(eq(chatArchives.userId, user.id))
        .orderBy(desc(chatArchives.createdAt)).offset(KEEP_ARCHIVES);
      for (const { id } of old) await tx.delete(chatArchives).where(eq(chatArchives.id, id));
    }
    await saveMessages(user, next, tx);
    return next;
  });
}

export const listArchives = (user: User) =>
  db.select({ id: chatArchives.id, title: chatArchives.title, createdAt: chatArchives.createdAt }).from(chatArchives)
    .where(eq(chatArchives.userId, user.id)).orderBy(desc(chatArchives.createdAt));

export async function loadArchive(user: User, id: string) {
  const [chat] = await db.select().from(chatArchives).where(and(eq(chatArchives.id, id), eq(chatArchives.userId, user.id)));
  return chat && { ...chat, messages: chat.messages as AgentMessage[] };
}
