import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { User } from "@/db/schema";
import { API_ROUTES } from "@/lib/api-routes";
import { handle } from "@/lib/http";
import { createMcpServer } from "@/mcp/server";

/** Stands in for a user, because listing tools reads no one's data. */
const NOBODY = { id: "", name: "", city: "", diet: "veg", allergens: [], budget: null } as unknown as User;

/** Feeds the API and MCP panels. The tools come from the real server, so they are never out of date. */
export const GET = handle(async () => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer(NOBODY).connect(serverSide);
  const client = new Client({ name: "developer-panel", version: "1.0.0" });
  await client.connect(clientSide);
  const { tools } = await client.listTools();
  await client.close();
  return { routes: API_ROUTES, tools };
});
