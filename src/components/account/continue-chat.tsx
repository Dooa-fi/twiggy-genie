"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, errorText } from "@/lib/client";

/** Makes a past chat the current one, so the user can keep asking where they left off. */
export function ContinueChat({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function resume() {
    setBusy(true);
    try {
      await api("/api/chat/resume", "POST", { id });
      router.push("/");
      router.refresh();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }
  return (
    <div className="mt-8">
      <button type="button" onClick={resume} disabled={busy} className="btn-primary">Continue this chat</button>
      <p className="mt-2 text-sm text-muted">Your current chat moves to history, so nothing is lost.</p>
      <p role="alert" className="mt-2 font-semibold text-tomato empty:hidden">{error}</p>
    </div>
  );
}
