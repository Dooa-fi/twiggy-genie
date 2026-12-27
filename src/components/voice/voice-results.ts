import type { DynamicToolUIPart } from "ai";
import type { AgentMessage } from "@/agent/types";
import type { Cart } from "@/lib/cart";
import type { getMenu, searchRestaurants } from "@/lib/search";
import { readToolResult } from "../chat/tool-results";

export function voiceTools(message?: AgentMessage) {
  return message?.parts.filter((p): p is DynamicToolUIPart => p.type === "dynamic-tool") ?? [];
}

/** True once this reply holds a placed order, which is when a call can end. */
export const orderPlaced = (message?: AgentMessage) =>
  voiceTools(message).some((t) => t.toolName === "place_order" && t.state === "output-available" && !!(readToolResult(t).data as { order_id?: string } | undefined)?.order_id);

const GOODBYES = new Set([
  "done", "ok done", "okay done", "all done", "that's all", "thats all", "that's it", "thats it", "nothing else", "no that's all",
  "thanks", "thank you", "ok thanks", "ok thank you", "thank you so much", "bye", "ok bye", "goodbye", "bye bye",
  "bas", "bas itna hi", "ho gaya", "ok ho gaya", "theek hai bas", "shukriya", "dhanyavaad",
  "बस", "बस इतना ही", "हो गया", "ठीक है बस", "शुक्रिया", "धन्यवाद", "बाय", "ओके बाय", "थैंक यू", "ओके डन", "डन",
]);

/** A plain goodbye. Only used when no preview is waiting, so "ok done" there still means yes. */
export const isGoodbye = (text: string) =>
  GOODBYES.has(text.toLowerCase().replace(/[.,!?।]+/gu, " ").replace(/\s+/g, " ").trim());

type Option = { dish_id: string; name: string; restaurant: string; price: number; eta_minutes: number };

export function foodOptions(tools: DynamicToolUIPart[], reply: string) {
  const dishes = new Map<string, Option>();
  for (const tool of tools) {
    const { data } = readToolResult(tool);
    if (!data) continue;
    if (tool.toolName === "search_restaurants") {
      const search = data as Awaited<ReturnType<typeof searchRestaurants>>;
      for (const r of search.restaurants) {
        for (const d of r.matching_dishes) dishes.set(d.dish_id, { ...d, restaurant: r.name });
      }
      for (const d of Object.values(search.picks ?? {})) dishes.set(d.dish_id, { ...d, name: d.dish });
    }
    if (tool.toolName === "get_menu") {
      const menu = data as Awaited<ReturnType<typeof getMenu>>;
      for (const d of menu.dishes) {
        if (d.allowed && menu.restaurant.is_open) dishes.set(d.dish_id, { ...d, restaurant: menu.restaurant.name });
      }
    }
  }
  // Keep ordinal follow-ups aligned with the order of the spoken suggestions.
  const line = reply.toLowerCase();
  const matches = new Map<number, { dish: Option; score: number }>();
  for (const dish of dishes.values()) {
    const name = line.indexOf(dish.name.toLowerCase());
    const price = line.search(new RegExp("\\b" + dish.price + "\\b"));
    const restaurant = line.indexOf(dish.restaurant.toLowerCase());
    const index = name >= 0 ? name : price;
    if (index < 0) continue;
    const score = Number(name >= 0) + Number(price >= 0) + Number(restaurant >= 0);
    if ((matches.get(index)?.score ?? 0) < score) matches.set(index, { dish, score });
  }
  const ranked = [...matches.entries()].sort(([a], [b]) => a - b).map(([, match]) => match.dish);
  return (ranked.length ? ranked : [...dishes.values()]).slice(0, 3);
}

// Read the confirmed amounts from the same snapshot as the order, even if the model omitted them.
export function spokenAnswer(message: AgentMessage, reply: string, heard = "") {
  const last = voiceTools(message).at(-1);
  if (!last) return reply;
  const { data, error } = readToolResult(last);
  const hindi = /[\u0900-\u097f]/.test(reply || heard);
  if (error?.code === "ASK_AGAIN") return reply || "Please confirm once more. Should I place this order?";
  if (last.toolName === "place_order" && data && !reply) {
    const orders = [data, ...(data.other_orders ?? [])];
    const total = orders.reduce((sum, o) => sum + o.total, 0);
    const eta = Math.max(...orders.map(o => o.eta_minutes));
    return hindi ? `ऑर्डर हो गया। कुल ${total} रुपये। लगभग ${eta} मिनट लगेंगे।`
      : `Order placed. Total ₹${total}. Your food should arrive within ${eta} minutes.`;
  }
  if (last.toolName !== "preview_order" || !data?.cart) return reply;
  const cart: Cart = data.cart;
  const names = cart.items.map(i => i.quantity + " " + i.name + (i.cooking_note ? ", " + i.cooking_note : "")).join(", ");
  const summary = names.length < 425 ? names : cart.items.reduce((count, i) => count + i.quantity, 0) + " items";
  const eta = cart.eta_minutes ? (hindi ? ` लगभग ${cart.eta_minutes} मिनट में आ जाएगा।` : ` It should arrive in about ${cart.eta_minutes} minutes.`) : "";
  const warning = data.needs_second_confirmation ? (hindi ? " दो बार पुष्टि करनी होगी।" : " This needs two confirmations.") : "";
  return hindi
    ? `${summary}। कुल ${cart.total} रुपये।${eta}${warning} ऑर्डर कर दूँ?`
    : `${summary}. Total ₹${cart.total}.${eta}${warning} Shall I place the order?`;
}
