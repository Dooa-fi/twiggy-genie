import { z } from "zod";
import { handle, readJson, requireUser } from "@/lib/http";
import { listOrders, placeOrder } from "@/lib/orders";

export const GET = handle(async (request) => ({ orders: await listOrders(await requireUser(request)) }));

export const POST = handle(async (request) => {
  const user = await requireUser(request);
  const { confirmation_id } = await readJson(request, z.object({ confirmation_id: z.string() }));
  return Response.json(await placeOrder(user, confirmation_id), { status: 201 });
});
