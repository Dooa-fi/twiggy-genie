/**
 * Order-status simulator. A status is worked out from the time since the order was placed,
 * so there is no background worker to run, crash or drift.
 */
const STAGES = [
  { status: "PLACED", afterSeconds: 0 },
  { status: "ACCEPTED", afterSeconds: 20 },
  { status: "PREPARING", afterSeconds: 60 },
  { status: "OUT_FOR_DELIVERY", afterSeconds: 120 },
  { status: "DELIVERED", afterSeconds: 180 },
] as const;

export const ORDER_STATUSES = [...STAGES.map((s) => s.status), "CANCELLED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

type Timing = { placedAt: Date; cancelledAt: Date | null };

export function orderStatus(order: Timing, now = new Date()): OrderStatus {
  if (order.cancelledAt) return "CANCELLED";
  const seconds = (now.getTime() - order.placedAt.getTime()) / 1000;
  return STAGES.findLast((stage) => seconds >= stage.afterSeconds)?.status ?? "PLACED";
}

/** Once the kitchen starts cooking it is too late to cancel. */
export const canCancel = (status: OrderStatus) => status === "PLACED" || status === "ACCEPTED";

export const isFinished = (status: OrderStatus) => status === "DELIVERED" || status === "CANCELLED";

/** Every stage reached so far, with its time. */
export function orderTimeline(order: Timing, now = new Date()) {
  const end = order.cancelledAt ?? now;
  const reached: { status: OrderStatus; at: string }[] = STAGES
    .map((stage) => ({ status: stage.status, at: new Date(order.placedAt.getTime() + stage.afterSeconds * 1000) }))
    .filter((stage) => stage.at <= end)
    .map((stage) => ({ status: stage.status, at: stage.at.toISOString() }));
  if (order.cancelledAt) reached.push({ status: "CANCELLED", at: order.cancelledAt.toISOString() });
  return reached;
}
