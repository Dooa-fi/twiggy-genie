import { expect, test } from "vitest";
import { archiveChat, listArchives, loadArchive, loadMessages, saveMessages } from "@/agent/history";
import type { AgentMessage } from "@/agent/types";
import { newUser } from "./helpers";

const say = (role: "user" | "assistant", text: string): AgentMessage => ({ id: text, role, parts: [{ type: "text", text }] });

test("a new chat keeps the old one in history, only for its owner", async () => {
  const [user, other] = await Promise.all([newUser(), newUser()]);
  await saveMessages(user, [say("user", "something spicy under 300"), say("assistant", "Chilli paneer for ₹220?"), say("assistant", "{")]);
  await Promise.all([archiveChat(user), archiveChat(user)]);

  expect(await loadMessages(user)).toEqual([]);
  const chats = await listArchives(user);
  expect(chats.map((c) => c.title)).toEqual(["something spicy under 300"]);
  expect((await loadArchive(user, chats[0].id))?.messages.map((m) => m.parts.length)).toEqual([1, 1, 0]);
  expect(await loadArchive(other, chats[0].id)).toBeUndefined();

  await archiveChat(user);
  expect(await listArchives(user)).toHaveLength(1);
});

test("picking up a past chat swaps it with the current one", async () => {
  const [user, other] = await Promise.all([newUser(), newUser()]);
  await saveMessages(user, [say("user", "biryani for two")]);
  await archiveChat(user);
  await saveMessages(user, [say("user", "a dessert under 150")]);
  const [old] = await listArchives(user);

  await expect(archiveChat(other, old.id)).rejects.toMatchObject({ code: "CHAT_NOT_FOUND" });
  expect((await archiveChat(user, old.id)).map((m) => m.id)).toEqual(["biryani for two"]);
  expect((await loadMessages(user)).map((m) => m.id)).toEqual(["biryani for two"]);
  expect((await listArchives(user)).map((c) => c.title)).toEqual(["a dessert under 150"]);
});
