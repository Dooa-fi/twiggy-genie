"use client";

import { ChartColumn, ChevronDown, Code, MapPin, Menu, MessagesSquare, ShoppingBag, SquarePen, UserRound, Users } from "lucide-react";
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
      <button popoverTarget="app-menu" aria-label="Menu" title="Menu" className="btn-bar"><Menu aria-hidden className="size-[18px]" /></button>
      <nav id="app-menu" popover="auto" aria-label="Menu" className="app-menu">
        {loggedIn && <Link href="/account" className="menu-item"><UserRound aria-hidden className="size-[18px]" />Orders and account</Link>}
        {loggedIn && <Link href="/history" className="menu-item"><MessagesSquare aria-hidden className="size-[18px]" />Chat history</Link>}
        <Link href="/evals" className="menu-item"><ChartColumn aria-hidden className="size-[18px]" />Evals report</Link>
        <ThemeToggle labelled />
        <a href="https://github.com/Dooa-fi/twiggy-genie" target="_blank" rel="noreferrer" className="menu-item"><Code aria-hidden className="size-[18px]" />Source code</a>
      </nav>
      {loggedIn
        ? (
          <button id="cart-toggle" aria-controls="cart-panel" onClick={onCart} aria-expanded={cart.open} title={cart.count > 0 ? `Cart, ${rupees(cart.total)}` : "Cart"} className="btn ml-1 gap-1.5 bg-ink pr-2 pl-3 text-paper tabular-nums hover:opacity-85">
            <ShoppingBag aria-hidden className="size-[18px] shrink-0" />
            <span className="sr-only">Cart{cart.count > 0 && `, ${rupees(cart.total)}`}</span>
            <span key={cart.count} className="cart-count grid h-7 min-w-7 place-items-center rounded-full bg-paper px-1.5 text-[15px] text-ink">{cart.count}<span className="sr-only"> items</span></span>
          </button>
        )
        : <button onClick={onLogin} className="btn ml-1 bg-ink px-4 sm:px-6 text-paper hover:opacity-85">Log in</button>}
    </header>
  );
}
