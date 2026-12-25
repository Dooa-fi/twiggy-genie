import { handle, readJson } from "@/lib/http";
import { createEvalUser, evalProfileInput } from "@/lib/profile";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { issueToken } from "@/lib/tokens";

/** Required by the brief: creates a fresh user with the given profile and returns their MCP token. */
export const POST = handle(async (request) => {
  await rateLimit(`eval:${clientIp(request.headers)}`, 500, 3600);
  const user = await createEvalUser(await readJson(request, evalProfileInput));
  return { token: await issueToken(user.id) };
});
