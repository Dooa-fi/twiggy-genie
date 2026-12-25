import { handle, requireUser } from "@/lib/http";
import { getOrder } from "@/lib/orders";

export const GET = handle<RouteContext<"/api/orders/[id]">>(async (request, { params }) =>
  getOrder(await requireUser(request), (await params).id));
