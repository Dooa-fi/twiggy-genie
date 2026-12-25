import { handle, requireSession } from "@/lib/http";
import { rotateToken } from "@/lib/tokens";

/** Makes a new MCP token for the logged-in user. The old one stops working. */
export const POST = handle(async (request) => ({ token: await rotateToken((await requireSession(request)).id) }));
