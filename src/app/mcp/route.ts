import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { userFromToken } from "@/lib/tokens";
import { bearerToken, errorResponse } from "@/lib/http";
import { createMcpServer } from "@/mcp/server";

/** Streamable HTTP endpoint. Stateless: each request carries its own token, so any instance can answer it. */
export async function POST(request: Request) {
  try {
    // Native clients omit Origin. Browser requests must come from our own origin.
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin && origin !== process.env.BETTER_AUTH_URL) {
      return new Response(null, { status: 403 });
    }
    const token = bearerToken(request);
    const user = token ? await userFromToken(token) : null;
    if (!user) {
      return Response.json(
        { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Send a valid token as 'Authorization: Bearer <token>'." } },
        { status: 401, headers: { "WWW-Authenticate": 'Bearer realm="twiggy"' } },
      );
    }
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
    await createMcpServer(user).connect(transport);
    return await transport.handleRequest(request);
  } catch (error) {
    return errorResponse(error);
  }
}

/** There are no server-pushed streams or sessions, which the MCP spec signals with 405. */
const notAllowed = () => new Response(null, { status: 405, headers: { Allow: "POST" } });
export { notAllowed as GET, notAllowed as DELETE };
