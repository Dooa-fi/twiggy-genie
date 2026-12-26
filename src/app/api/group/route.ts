import { shareCart } from "@/lib/group";
import { handle, requireSession } from "@/lib/http";

/** Starts a group order and returns the link to share. */
export const POST = handle(async (request) => {
  const code = await shareCart(await requireSession(request));
  return { url: new URL(`/group/${code}`, request.url).href };
});
