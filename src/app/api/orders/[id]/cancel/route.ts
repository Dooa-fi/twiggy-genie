import { handle, requireUser } from "@/lib/http";
import { cancelOrder } from "@/lib/orders";

export const POST = handle<RouteContext<"/api/orders/[id]/cancel">>(async (request, { params }) =>
  cancelOrder(await requireUser(request), (await params).id));
