"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { APP_NAME } from "@/lib/brand";

/** A smiling, steaming bowl on a 13 by 12 grid. The same drawing is the browser tab icon in app/icon.svg. */
const LOGO_PATH = "M4 0h1v1h-1zM8 0h1v1h-1zM3 1h1v1h-1zM7 1h1v1h-1zM4 2h1v1h-1zM8 2h1v1h-1zM0 4h13v1h-13zM0 5h13v1h-13zM1 6h3v1h-3zM5 6h3v1h-3zM9 6h3v1h-3zM1 7h3v1h-3zM5 7h3v1h-3zM9 7h3v1h-3zM1 8h4v1h-4zM8 8h4v1h-4zM2 9h9v1h-9zM3 10h7v1h-7zM4 11h5v1h-5z";

export function Logo({ onNewChat, busy }: { onNewChat?: () => void; busy?: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  async function home() {
    if (onNewChat) return onNewChat();
    setPending(true);
    try {
      await api("/api/chat", "DELETE");
      router.push("/");
      router.refresh();
    } catch {
      setPending(false);
      window.alert("Couldn’t start a new chat. Try again.");
    }
  }
  return (
    <button type="button" onClick={home} disabled={busy || pending} title="Start a new chat" aria-label={`${APP_NAME}, home`} className="grid size-11 shrink-0 place-items-center rounded-lg">
      <svg aria-hidden viewBox="0 0 13 12" shapeRendering="crispEdges" className="h-8 w-[35px] shrink-0 fill-accent"><path d={LOGO_PATH} /></svg>
    </button>
  );
}
