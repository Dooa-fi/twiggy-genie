import { z } from "zod";
import { MAX_QUANTITY } from "@/lib/cart";
import { addToGroup, removeFromGroup, viewGroup } from "@/lib/group";
import { handle, readJson, requireSession } from "@/lib/http";
import { rateLimit } from "@/lib/rate-limit";

const addInput = z.object({ dish_id: z.string(), quantity: z.number().int().min(1).max(MAX_QUANTITY).default(1) });

export const GET = handle<RouteContext<"/api/group/[code]">>(async (request, { params }) => {
  const query = new URL(request.url).searchParams.get("q")?.slice(0, 100) || undefined;
  return viewGroup((await params).code, await requireSession(request), query);
});

export const POST = handle<RouteContext<"/api/group/[code]">>(async (request, { params }) => {
  const guest = await requireSession(request);
  await rateLimit(`group:${guest.id}`, 60, 600);
  const { dish_id, quantity } = await readJson(request, addInput);
  return addToGroup((await params).code, guest, dish_id, quantity);
});

export const DELETE = handle<RouteContext<"/api/group/[code]">>(async (request, { params }) => {
  const guest = await requireSession(request);
  await rateLimit(`group:${guest.id}`, 60, 600);
  const { dish_id } = await readJson(request, z.object({ dish_id: z.string() }));
  return removeFromGroup((await params).code, guest, dish_id);
});
