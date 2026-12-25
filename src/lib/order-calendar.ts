import type { Order } from "./orders";

const DAY = 86_400_000;
const WEEKS = 53;
/** What a day has to come to, in rupees, for each darker shade. */
export const SHADE_FROM = [1, 250, 500, 1000];

export type Day = { date: string; spent: number; orders: Order[]; /** 0 is no order, 4 is the biggest. */ shade: number };

/** The date in India, as yyyy-mm-dd. */
const indianDate = (time: number) => new Date(time + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** The last year as weeks of days, Sunday first, like GitHub's contribution graph. Cancelled orders don't count. */
export function orderCalendar(orders: Order[], now = new Date()): Day[][] {
  const byDate = Map.groupBy(orders.filter((order) => order.status !== "CANCELLED"), (order) => indianDate(Date.parse(order.placed_at)));
  const today = Date.parse(indianDate(now.getTime())); // midnight UTC of the Indian date, so adding days is safe
  const firstSunday = today - (new Date(today).getUTCDay() + (WEEKS - 1) * 7) * DAY;

  return Array.from({ length: WEEKS }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => firstSunday + (week * 7 + weekday) * DAY)
      .filter((time) => time <= today)
      .map((time) => {
        const date = new Date(time).toISOString().slice(0, 10);
        const onDay = byDate.get(date) ?? [];
        const spent = onDay.reduce((sum, order) => sum + order.total, 0);
        return { date, spent, orders: onDay, shade: SHADE_FROM.filter((from) => spent >= from).length };
      }));
}
