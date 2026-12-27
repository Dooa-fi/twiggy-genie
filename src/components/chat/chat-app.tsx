"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { Check, Clock, Dices, Flame, History, X, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Suggestion } from "@/agent/suggestions";
import type { AgentMessage } from "@/agent/types";
import { LoginDialog } from "@/components/account/login-dialog";
import { ProfileDialog, type ProfileChanges } from "@/components/account/profile-dialog";
import type { Profile } from "@/components/account/profile-fields";
import { CartFlight } from "../cart/cart-flight";
import { CartPanel } from "@/components/cart/cart-panel";
import { FoodMascot } from "@/components/start/food-mascot";
import { PixelBackdrop } from "@/components/start/pixel-backdrop";
import { DIETS } from "@/components/ui/food-mark";
import { VoiceSession } from "../voice/voice-session";
import { orderPlaced, spokenAnswer } from "../voice/voice-results";
import { useVoice, type VoiceServices } from "@/components/voice/use-voice";
import type { Cart } from "@/lib/cart";
import { api } from "@/lib/client";
import { Waiting } from "./agent-steps";
import { Composer } from "./composer";
import { Message, textOf } from "./message";
import { readToolResult } from "./tool-results";
import { TopBar } from "./top-bar";

const YES = "Yes, place the order";
/** Where a guest's first message waits while they log in. */
const WAITING_MESSAGE = "waiting-message";
const SUGGESTION_ICONS: Record<Suggestion["icon"], LucideIcon> = {
  usual: History, meal: Clock, spicy: Flame, surprise: Dices,
};

const wideQuery = "(min-width: 64rem)";
const isWide = () => matchMedia(wideQuery).matches;
function observeWidth(update: () => void) {
  const query = matchMedia(wideQuery);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}

type Props = { /** null until they log in */ user: Profile | null; initialMessages: AgentMessage[]; initialCart: Cart; suggestions: Suggestion[]; voiceServices: VoiceServices };

export function ChatApp({ user, initialMessages, initialCart, suggestions, voiceServices }: Props) {
  const router = useRouter();
  const [cart, setCart] = useState(initialCart);
  const wide = useSyncExternalStore(observeWidth, isWide, () => false);
  const [refreshing, setRefreshing] = useState(false);
  const [cartError, setCartError] = useState("");
  const cartVersion = useRef(0);
  const [chatError, setChatError] = useState("");
  const [input, setInput] = useState("");
  /** auto: beside the chat once there is food in it. The user's own choice wins after that. */
  const [cartPanel, setCartPanel] = useState<"auto" | "open" | "closed">("auto");
  const [dialog, setDialog] = useState<"login" | "food" | "delivery" | null>(null);
  /** What a guest picks before they have an account. Sign-up starts from it. */
  const [guestChoices, setGuestChoices] = useState<ProfileChanges>({});
  const [voiceStart, setVoiceStart] = useState(0);
  /** The group link, while friends may be adding to the cart. */
  const [invite, setInvite] = useState("");
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollPane = useRef<HTMLElement>(null);
  const [typed, setTyped] = useState(false);

  // The server keeps the history, so only the new text is sent.
  const [transport] = useState(() => new DefaultChatTransport<AgentMessage>({
    api: "/api/chat",
    prepareSendMessagesRequest: ({ messages, body }) => ({ body: { text: textOf(messages.at(-1)!), ...body } }),
  }));
  const { messages, sendMessage, setMessages, status, error, stop, clearError } = useChat<AgentMessage>({
    messages: initialMessages,
    transport,
    onFinish: ({ message, isAbort, isError }) => {
      if (!isError) void voice.answer(isAbort ? "" : spokenAnswer(message, textOf(message), voice.heard), orderPlaced(message));
    },
    onError: (e) => void voice.answer(readChatError(e)),
  });
  const busy = status === "submitted" || status === "streaming";
  const latest = messages.at(-1);
  const chatting = messages.length > 0;

  const send = (text: string, spoken = false) => {
    if (!text.trim() || busy) return;
    if (!user) {
      sessionStorage.setItem(WAITING_MESSAGE, text.trim());
      // Next frame, so the Enter that sent this can't also submit the empty login form.
      requestAnimationFrame(() => setDialog("login"));
      return;
    }
    setTyped(!spoken);
    setChatError("");
    if (!spoken) setInput("");
    if (!isWide()) setCartPanel("auto");
    void sendMessage({ text: text.trim() }, { body: { spoken } });
  };
  function saveDraft(text: string) {
    setInput(text);
    requestAnimationFrame(() => inputRef.current?.focus());
  }
  const voice = useVoice({
    busy, services: voiceServices,
    onMessage: message => {
      setTyped(false);
      setMessages(previous => previous.at(-1)?.id === message.id
        ? [...previous.slice(0, -1), message] : [...previous, message]);
    },
    previewVisible: latest?.role === "assistant" && latest.parts.some(p =>
      p.type === "dynamic-tool" && p.state === "output-available" &&
      ((p.toolName === "preview_order" && !!readToolResult(p).data) || readToolResult(p).error?.code === "ASK_AGAIN")),
    onDraft: text => saveDraft([input.trim(), text].filter(Boolean).join(" ")),
    onSaid: (text, spoken) => {
      const message = spoken ? text : [input.trim(), text].filter(Boolean).join(" ");
      if (busy || message.length > 1000) {
        voice.stop();
        saveDraft(message);
        return;
      }
      send(message, spoken);
    },
  });

  useEffect(() => {
    if (!voice.conversation || status !== "streaming" || latest?.role !== "assistant") return;
    const tools = latest.parts.filter(p => p.type === "dynamic-tool");
    if (tools.length && tools.every(t => ["search_restaurants", "get_menu"].includes(t.toolName) && readToolResult(t).data)) {
      voice.readLead(textOf(latest));
    }
  }, [voice, latest, status]);

  function sendDraft() {
    if (busy || !input.trim() || input.length > 1000) return;
    send(input);
  }

  // Send what they typed before logging in.
  useEffect(() => {
    const text = sessionStorage.getItem(WAITING_MESSAGE);
    if (!user || !text) return;
    sessionStorage.removeItem(WAITING_MESSAGE);
    void sendMessage({ text });
  }, [user, sendMessage]);

  const refreshCart = useCallback(() => {
    const version = ++cartVersion.current;
    return api<Cart>("/api/cart").catch(() => null).then((updated) => {
      if (version !== cartVersion.current) return;
      setRefreshing(false);
      setCartError(updated ? "" : "Couldn’t refresh your cart.");
      if (updated) setCart(updated);
    });
  }, []);

  async function inviteFriends() {
    try {
      const { url } = await api<{ url: string }>("/api/group", "POST");
      setInvite(url);
      await navigator.clipboard?.writeText(url).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 5000);
    } catch {
      setChatError("Couldn’t create an invite link. Try again.");
    }
  }

  // Friends add from the shared link, so keep the cart fresh while it is out.
  useEffect(() => {
    if (!invite) return;
    const timer = setInterval(refreshCart, 8000);
    return () => clearInterval(timer);
  }, [invite, refreshCart]);

  async function saveProfile(changes: ProfileChanges) {
    if (!user) return setGuestChoices({ ...guestChoices, ...changes });
    await api("/api/profile", "PATCH", changes);
    router.refresh();
    await refreshCart(); // delivery times and warnings may be different now
  }

  // Search and tracking never change the cart. Avoid a network request for every read.
  const cartTools = latest?.parts.filter((p) => p.type === "dynamic-tool" &&
    ["add_to_cart", "update_cart_item", "place_order", "add_allergen"].includes(p.toolName)) ?? [];
  const finishedTools = cartTools.filter((p) => p.type === "dynamic-tool" && p.state === "output-available").length;
  useEffect(() => {
    if (finishedTools > 0) void refreshCart();
  }, [finishedTools, latest?.id, refreshCart]);

  // Never scroll the document or an ancestor of the chat. Follow replies only
  // while the reader is at the bottom, or when they submit a new request.
  useEffect(() => {
    const pane = scrollPane.current;
    if (pane && status === "submitted") pane.scrollTop = pane.scrollHeight;
  }, [status]);

  useEffect(() => {
    const pane = scrollPane.current;
    const log = pane?.firstElementChild;
    if (!pane || !log) return;
    pane.scrollTop = pane.scrollHeight;
    let pinned = true;
    const scroll = () => { pinned = pane.scrollHeight - pane.clientHeight - pane.scrollTop < 48; };
    const resize = new ResizeObserver(() => { if (pinned) pane.scrollTop = pane.scrollHeight; });
    resize.observe(pane);
    resize.observe(log);
    pane.addEventListener("scroll", scroll);
    return () => { resize.disconnect(); pane.removeEventListener("scroll", scroll); };
  }, [chatting]);

  async function clearChat() {
    try {
      if (user && messages.length) await api("/api/chat", "DELETE");
      clearError();
      setInput("");
      setCartPanel("closed");
      setChatError("");
      setMessages([]);
    } catch {
      setChatError("Couldn’t start a new chat. Try again.");
    }
  }

  const profile: ProfileChanges = user ?? guestChoices;
  const itemCount = cart.items.reduce((sum, item) => sum + item.quantity, 0);
  const cartShown = cartPanel === "open" || (wide && cartPanel === "auto" && itemCount > 0);
  const overlay = !wide && cartShown;
  function toggleCart() {
    if (!cartShown) { setRefreshing(true); void refreshCart(); }
    setCartPanel(cartShown ? "closed" : "open");
  }
  const closeCart = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!overlay) return;
    closeCart.current?.focus();
    return () => document.getElementById("cart-toggle")?.focus({ preventScroll: true });
  }, [overlay]);
  const askToLogIn = async () => setDialog("login");
  const stopLoggingIn = () => { sessionStorage.removeItem(WAITING_MESSAGE); setDialog(null); };
  const askForChange = () => { setInput(""); inputRef.current?.focus(); };

  return (
    <div className="app-shell flex h-dvh">
      <CartFlight message={typed && !voice.conversation ? latest : undefined} />
      <div inert={overlay} className="chat-column [container-type:size] relative isolate flex min-w-0 flex-1 flex-col">
        <PixelBackdrop quiet={chatting} />
        <TopBar loggedIn={user !== null} messages={messages} busy={busy || voice.inCall}
          location={profile.city ? `${profile.area}, ${profile.city}` : ""}
          cart={{ count: itemCount, total: cart.total, open: cartShown }}
          onTestVoice={user && !busy && !input && voice.state === "off" && voiceServices.speak && typeof window !== "undefined" && !!window.AudioContext ? () => { setVoiceStart(messages.length); return voice.testVoice(); } : undefined} onNewChat={clearChat} onLocation={() => setDialog("delivery")} onCart={toggleCart} onLogin={askToLogIn} onInvite={inviteFriends} />
        <div role="status" className="pointer-events-none fixed top-20 right-4 z-50 sm:right-[3.6vw]">
          {copied && (
            <p className="toast pointer-events-auto flex max-w-xs items-start gap-2 rounded-2xl bg-ink px-4 py-3 text-sm text-paper shadow-lg">
              <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-leaf" />
              <span><b className="block">Link copied</b>Friends who open it can add to your cart. <a href={invite} target="_blank" rel="noreferrer" className="underline">Open it</a></span>
            </p>
          )}
        </div>

        <div className={`flex min-h-0 flex-1 flex-col ${chatting ? "" : "overflow-y-auto"}`}>
          {chatting
            ? (
              <main ref={scrollPane} className="overscroll-contain fade-top min-h-0 flex-1 [overflow-wrap:anywhere] overflow-y-auto px-4 sm:px-6">
                <div role="log" aria-label="Conversation" className="mx-auto flex min-h-full max-w-2xl flex-col gap-7 py-6">
                  {messages.map((message, i) => (
                    <Message key={message.id} cart={cart} message={message} latest={i === messages.length - 1} busy={busy || voice.inCall} streaming={busy}
                      onSend={send} onYes={() => send(YES)} onChange={askForChange} />
                  ))}
                  {status === "submitted" && messages.at(-1)?.role === "user" && <Waiting />}
                  {(error || chatError) && <p role="alert" className="rounded-2xl bg-tomato-soft px-4 py-3 text-tomato">{error ? readChatError(error) : chatError}</p>}
                  
                </div>
              </main>
            )
            : (
              <div className="welcome mt-auto px-4 pt-2 pb-6 text-center sm:pb-9">
                <FoodMascot />
                <h1 className="headline mt-2">What are you craving?</h1>
              </div>
            )}

          <div key="composer" className={`compose-box mx-auto w-full max-w-[48rem] px-3 pb-5 sm:px-6 ${chatting ? "in-chat" : ""}`}>
            <Composer value={input} onChange={setInput} onSend={sendDraft} onStop={stop} busy={busy} voice={user ? { ...voice, start: () => { setVoiceStart(messages.length); voice.start(); } } : { ...voice, start: askToLogIn, dictate: askToLogIn }} inputRef={inputRef}
              diet={profile.diet ? DIETS[profile.diet].label : ""} onPreferences={() => setDialog("food")}
              />
          </div>

          {!chatting && (
            <>
              <ul inert={voice.inCall} className="suggestions mx-auto flex max-w-2xl flex-wrap justify-center gap-2 px-4 pb-3">
                {suggestions.map(({ icon, label, message }) => {
                  const Icon = SUGGESTION_ICONS[icon];
                  return <li key={label}><button onClick={() => send(message)} title={message} className="suggestion btn-quiet text-sm font-medium"><Icon aria-hidden className="size-[18px] text-muted" />{label}</button></li>;
                })}
              </ul>
              <div className="history-link mt-auto pt-4 pb-3 text-center text-sm">
                <button onClick={() => (user ? router.push("/account") : setDialog("login"))} className="btn font-medium text-muted hover:text-ink"><History aria-hidden className="size-[18px]" />Order history</button>
              </div>
            </>
          )}
        </div>
      </div>

      {overlay && <div aria-hidden onClick={toggleCart} className="fixed inset-0 z-10 bg-black/35" />}
      {user && (
        <aside id="cart-panel" role={overlay ? "dialog" : undefined} aria-modal={overlay || undefined}
          onKeyDown={(event) => { if (event.key === "Escape") toggleCart(); }} aria-label="Cart" className={`cart-drawer relative w-[clamp(20rem,30vw,25rem)] shrink-0 overflow-y-auto overscroll-contain border-line bg-card lg:my-3 lg:mr-3 lg:rounded-[28px] lg:border ${cartPanel === "open" ? "max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:w-[min(100%,26rem)]" : "max-lg:hidden"} ${cartShown ? "" : "lg:hidden"}`}>
          <button ref={closeCart} onClick={toggleCart} aria-label="Close cart" className="btn absolute top-4 right-4 z-10 size-11 p-0 hover:bg-soft"><X aria-hidden className="size-5" /></button>
          {cartError && <button className="btn mt-14 text-tomato" onClick={() => refreshCart()}>{cartError} Retry</button>}
          <CartPanel refreshing={refreshing || (busy && cartTools.length > finishedTools)} user={user} cart={cart} onCart={(next) => { cartVersion.current++; setRefreshing(false); setCartError(""); setCart(next); }} busy={busy || voice.inCall || refreshing || !!cartError} onCheckout={() => send("Show me the order preview")} />
        </aside>
      )}
      {voice.conversation && <VoiceSession voice={voice} messages={messages.slice(voiceStart)} cart={cart} cartError={cartError}
        onEnd={() => { voice.stop(); if (busy) void stop(); void refreshCart(); }} />}
      {dialog === "login" && <LoginDialog chosen={guestChoices} onClose={stopLoggingIn} />}
      {(dialog === "food" || dialog === "delivery") && <ProfileDialog part={dialog} saved={profile} onSave={saveProfile} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** The chat hook gives the raw response body, which is our API's JSON error. */
function readChatError(error: Error): string {
  try {
    return JSON.parse(error.message).error.message;
  } catch {
    return error.message || "Can't reach the server. Check your connection and try again.";
  }
}
