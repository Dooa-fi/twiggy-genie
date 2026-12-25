import { ChatApp } from "@/components/chat/chat-app";
import { loadMessages } from "@/agent/history";
import { suggestionsFor } from "@/agent/suggestions";
import { getCart, type Cart } from "@/lib/cart";
import { getUser } from "@/lib/http";
import { getUsual } from "@/lib/orders";
import { publicProfile } from "@/lib/profile";
import { voiceServices } from "@/lib/voice";

const EMPTY_CART: Cart = { restaurants: [], items: [], total: 0, eta_minutes: null, warnings: [] };

export default async function HomePage() {
  const user = await getUser();
  // Anyone can look around. Login comes with the first message.
  if (!user) return <ChatApp key="guest" user={null} initialMessages={[]} initialCart={EMPTY_CART} suggestions={suggestionsFor()} voiceServices={voiceServices()} />;

  const [messages, cart, usual] = await Promise.all([loadMessages(user), getCart(user), getUsual(user)]);
  return <ChatApp key={user.id} user={publicProfile(user)} initialMessages={messages} initialCart={cart} suggestions={suggestionsFor(usual)} voiceServices={voiceServices()} />;
}
