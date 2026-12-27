import { z } from "zod";
import { archiveChat } from "@/agent/history";
import { handle, readJson, requireUser } from "@/lib/http";

/** Picks up a chat from history. The current one moves to history in its place. */
export const POST = handle(async (request) => {
  const user = await requireUser(request);
  const { id } = await readJson(request, z.object({ id: z.string().uuid() }));
  return { messages: await archiveChat(user, id) };
});
