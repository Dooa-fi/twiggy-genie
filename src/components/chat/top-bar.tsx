"use client";

import { ChevronDown, MapPin, ShoppingBag, SquarePen, UserRound, Users } from "lucide-react";
import Link from "next/link";
import { DeveloperButtons } from "@/components/developer/developer-panel";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import type { AgentMessage } from "@/agent/types";
import { rupees } from "@/lib/money";

type Props = {
  loggedIn: boolean;
  messages: AgentMessage[];
  busy: boolean;
  /** Empty until a guest picks one. */
  location: string;
  cart: { count: number; total: number; open: boolean };
  onNewChat: () => void;
  onLocation: () => void;
  onCart: () => void;
  onTestVoice?: () => void;
  onLogin: () => void;
  onInvite: () => void;
};

export function TopBar({ loggedIn, messages, busy, location, cart, onNewChat, onLocation, onCart, onLogin, onInvite, onTestVoice }: Props) {
  return (
    <header className="app-header flex flex-wrap items-center gap-0.5 px-2 py-3 text-sm sm:gap-2 sm:px-[3.6vw] sm:py-5">
      <Logo onNewChat={onNewChat} busy={busy} />
      {messages.length > 0 && (
        <button onClick={onNewChat} disabled={busy} title="New chat" aria-label="New chat" className="new-chat btn-bar sm:ml-3"><SquarePen aria-hidden className="size-[18px]" /><span className="max-lg:sr-only">New chat</span></button>
      )}
      <button onClick={onLocation} aria-label={location || "Choose location"} title="Where to deliver" className="delivery-location btn-bar ml-auto min-w-11 max-w-[32%] font-medium">
        <MapPin aria-hidden className="size-[18px] shrink-0" />
        <span className="truncate max-md:sr-only">{location || "Choose location"}</span>
        <ChevronDown aria-hidden className="size-4 shrink-0 max-md:hidden" />
      </button>
      {loggedIn && <button onClick={onInvite} title="Share your cart with friends" className="btn-bar font-medium"><Users aria-hidden className="size-[18px]" /><span className="max-md:sr-only">Invite friends</span></button>}
      <DeveloperButtons loggedIn={loggedIn} messages={messages} onTestVoice={onTestVoice} />
      <ThemeToggle />
      {loggedIn && <Link href="/account" aria-label="Orders and account" title="Orders and account" className="btn-bar"><UserRound aria-hidden className="size-[18px]" /></Link>}
      {loggedIn
        ? (
          <button id="cart-toggle" aria-controls="cart-panel" onClick={onCart} aria-expanded={cart.open} className="btn ml-1 bg-ink pr-2 text-paper tabular-nums hover:opacity-85 max-sm:gap-1.5 max-sm:pl-3">
            <ShoppingBag aria-hidden className="size-[18px] shrink-0" />
            <span className="max-sm:sr-only">{cart.count > 0 ? rupees(cart.total) : "Cart"}</span>
            <span key={cart.count} className="cart-count grid h-7 min-w-7 place-items-center rounded-full bg-paper px-1.5 text-[15px] text-ink">{cart.count}<span className="sr-only"> items</span></span>
          </button>
        )
        : <button onClick={onLogin} className="btn ml-1 bg-ink px-4 sm:px-6 text-paper hover:opacity-85">Log in</button>}
    </header>
  );
}
