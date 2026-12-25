import { handle, requireUser } from "@/lib/http";
import { previewOrder } from "@/lib/orders";

export const POST = handle(async (request) => previewOrder(await requireUser(request)));
