"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef } from "react";

type Props = { title: string; about: string; onClose: () => void; children: React.ReactNode };

/** A box in the middle of the screen. The browser handles focus, Escape and blocking the page behind. */
export function Dialog({ title, about, onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => dialog.current?.showModal(), []);

  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby={titleId} className="pop m-auto max-h-[92dvh] w-[min(29rem,calc(100vw-1.5rem))] overflow-y-auto rounded-3xl border border-line bg-card p-6 text-ink shadow-2xl">
      <h2 id={titleId} className="pr-10 text-2xl">{title}</h2>
      <p className="mt-1 text-muted">{about}</p>
      {children}
      {/* Last, so opening the box puts the cursor in the first field. */}
      <button type="button" onClick={() => dialog.current?.close()} aria-label="Close" className="btn absolute top-3 right-3 size-11 p-0 hover:bg-soft"><X aria-hidden className="size-5" /></button>
    </dialog>
  );
}
