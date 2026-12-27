"use client";

import { Moon, Sun } from "lucide-react";

/** With `labelled`, a full-width menu row instead of an icon button. */
export function ThemeToggle({ labelled = false }: { labelled?: boolean }) {
  function toggle() {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch { /* The current page still switches in private mode. */ }
  }
  return (
    <button type="button" onClick={toggle} aria-label={labelled ? undefined : "Switch between light and dark"} title="Light or dark" className={labelled ? "menu-item" : "btn-bar"}>
      <Moon aria-hidden className="size-[18px] dark:hidden" />
      <Sun aria-hidden className="hidden size-[18px] dark:block" />
      {labelled && <><span className="dark:hidden">Dark mode</span><span className="hidden dark:inline">Light mode</span></>}
    </button>
  );
}
