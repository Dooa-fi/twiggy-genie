import { handle, requireUser } from "@/lib/http";
import { getMenu } from "@/lib/search";

export const GET = handle<RouteContext<"/api/restaurants/[id]/menu">>(async (request, { params }) =>
  getMenu(await requireUser(request), (await params).id));
