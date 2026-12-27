/** Every API route, as shown in the app's API panel. A test checks this list against the real files. */
export type ApiRoute = { method: "GET" | "POST" | "PATCH" | "DELETE"; path: string; about: string; login: boolean };

const open = (method: ApiRoute["method"], path: string, about: string): ApiRoute => ({ method, path, about, login: false });
const user = (method: ApiRoute["method"], path: string, about: string): ApiRoute => ({ method, path, about, login: true });

export const API_ROUTES: { group: string; routes: ApiRoute[] }[] = [
  {
    group: "Restaurants",
    routes: [
      user("GET", "/api/restaurants", "Search dishes. Filters: query, cuisine, veg_only, max_price, min_rating, max_eta_minutes, min_spice, max_spice, exclude_allergens, sort_by, limit"),
      user("GET", "/api/restaurants/[id]/menu", "One full menu, with a reason on each dish you can't have"),
    ],
  },
  {
    group: "Cart",
    routes: [
      user("GET", "/api/cart", "Your cart, grouped by restaurant, with total, delivery time and warnings"),
      user("POST", "/api/cart", "Add a dish. Unsafe dishes and closed restaurants are refused"),
      user("PATCH", "/api/cart", "Set cooking_note or quantity. An empty note clears it and quantity 0 removes the dish"),
      user("DELETE", "/api/cart", "Empty the cart"),
    ],
  },
  {
    group: "Orders",
    routes: [
      user("POST", "/api/orders/preview", "Check the cart and get a confirmation id, valid for 10 minutes"),
      user("POST", "/api/orders", "Place the order. Needs that confirmation id"),
      user("GET", "/api/orders", "Your recent orders"),
      user("GET", "/api/orders/[id]", "One order with its timeline"),
      user("GET", "/api/orders/[id]/events", "Live status updates over Server-Sent Events"),
      user("POST", "/api/orders/[id]/cancel", "Cancel, until the kitchen starts"),
    ],
  },
  {
    group: "Group orders",
    routes: [
      user("POST", "/api/group", "Share your cart as a link friends can add to"),
      user("GET", "/api/group/[code]", "The shared cart, and ?q= search safe for you and the host"),
      user("POST", "/api/group/[code]", "Add a dish to the shared cart"),
      user("DELETE", "/api/group/[code]", "Take back one of a dish you added"),
    ],
  },
  {
    group: "Agent",
    routes: [
      user("GET", "/api/chat", "The conversation so far"),
      user("POST", "/api/chat", "Send a message and stream the tool calls and reply"),
      user("DELETE", "/api/chat", "Start a new conversation. The old one moves to your chat history"),
      user("POST", "/api/chat/resume", "Pick up a chat from your history. The current one moves there"),
      user("POST", "/api/voice/sarvam", "Open a Sarvam Voice Agents call and sync its transcript"),
      open("POST", "/api/voice/sarvam/tool", "Indus webhook requiring a private bearer secret and active call"),
      user("POST", "/api/voice/agent", "Managed Deepgram Voice Agent. Returns 503 DISABLED unless ENABLE_DEEPGRAM=true"),
      user("POST", "/api/voice/transcribe", "Speech to text"),
      user("POST", "/api/voice/speak", "Text to speech"),
    ],
  },
  {
    group: "Account",
    routes: [
      open("POST", "/api/auth/[...all]", "Better Auth: sign-up/email, sign-in/email and sign-out"),
      open("GET", "/api/auth/[...all]", "Better Auth: get-session tells you who is logged in"),
      user("GET", "/api/profile", "Your diet, allergies, budget and address"),
      user("PATCH", "/api/profile", "Change your profile from a browser session"),
      user("POST", "/api/mcp-token", "Create an assistant token from a browser session"),
    ],
  },
  {
    group: "Testing",
    routes: [
      open("POST", "/api/eval/token", "Create a fresh test user from a profile and get their MCP token"),
      open("GET", "/api/developer", "This list, plus the MCP tools and their schemas"),
      open("GET", "/api/health", "Is the app and its database up?"),
    ],
  },
];
