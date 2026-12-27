import { MessageSquare } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { listArchives } from "@/agent/history";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { getUser } from "@/lib/http";

export const metadata = { title: "Chat history" };

const when = (date: Date) => date.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export default async function HistoryPage() {
  const user = await getUser();
  if (!user) redirect("/");
  const chats = await listArchives(user);

  return (
    <>
      <header className="flex items-center gap-1 px-3 py-3 sm:px-6"><Logo /><span className="ml-auto" /><ThemeToggle /></header>
      <main className="mx-auto max-w-2xl px-4 py-10">
        <h1 className="text-3xl">Chat history</h1>
        <p className="mt-1 text-muted">Each time you start a new chat, the last one is kept here. Your current chat is on the <Link href="/" className="underline underline-offset-4">home page</Link>.</p>
        {chats.length === 0 && <p className="mt-8 text-muted">No past chats yet.</p>}
        <ul className="mt-6 divide-y divide-line rounded-2xl border border-line empty:hidden">
          {chats.map((c) => (
            <li key={c.id}>
              <Link href={`/history/${c.id}`} className="flex items-center gap-3 p-4 hover:bg-soft">
                <MessageSquare aria-hidden className="size-4 shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate">{c.title}</span>
                <span className="shrink-0 text-sm text-muted tabular-nums">{when(c.createdAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
