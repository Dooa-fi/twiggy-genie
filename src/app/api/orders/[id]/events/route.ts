import { setTimeout as sleep } from "node:timers/promises";
import { handle, requireUser } from "@/lib/http";
import { getOrder } from "@/lib/orders";
import { isFinished } from "@/lib/tracking";

export const maxDuration = 300;
const CHECK_EVERY_MS = 2000;

/** Live tracking over Server-Sent Events: one message per status change, until the order is finished. */
export const GET = handle<RouteContext<"/api/orders/[id]/events">>(async (request, { params }) => {
  const user = await requireUser(request);
  const { id } = await params;
  let order = await getOrder(user, id); // a wrong id becomes a normal 404 before the stream opens

  const encoder = new TextEncoder();
  let cancelled = false;
  const stream = new ReadableStream({
    cancel() { cancelled = true; },
    async start(controller) {
      let last = "";
      while (!cancelled && !request.signal.aborted) {
        if (order.status !== last) controller.enqueue(encoder.encode(`data: ${JSON.stringify(order)}\n\n`));
        last = order.status;
        if (isFinished(order.status)) break;
        await sleep(CHECK_EVERY_MS);
        if (cancelled || request.signal.aborted) return;
        order = await getOrder(user, id);
      }
      if (!cancelled && !request.signal.aborted) controller.close();
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" },
  });
});
