import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { loadArchive } from "@/agent/history";
import { ContinueChat } from "@/components/account/continue-chat";
import { toolSentence } from "@/components/chat/tool-results";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { getUser } from "@/lib/http";

export const metadata = { title: "Past chat" };

export default async function PastChatPage({ params }: PageProps<"/history/[id]">) {
  const user = await getUser();
  if (!user) redirect("/");
  const { id } = await params;
  const chat = /^[0-9a-f-]{36}$/.test(id) ? await loadArchive(user, id) : undefined;
  if (!chat) notFound();

  return (
    <>
      <header className="flex items-center gap-1 px-3 py-3 sm:px-6"><Logo /><span className="ml-auto" /><ThemeToggle /></header>
      <main className="mx-auto max-w-2xl px-4 py-10">
        <Link href="/history" className="text-sm text-muted underline underline-offset-4">All chats</Link>
        <h1 className="mt-2 text-2xl">{chat.title}</h1>
        <div className="mt-6 space-y-4">
          {chat.messages.map((m) => {
            const text = m.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n").replaceAll("**", "").trim();
            if (m.role === "user") return text && <p key={m.id} className="ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-md bg-ink px-4 py-2.5 whitespace-pre-wrap text-paper">{text}</p>;
            const tools = m.parts.filter((p) => p.type === "dynamic-tool");
            return (
              <div key={m.id} className="space-y-1">
                {tools.length > 0 && <p className="text-sm text-muted">{tools.map((t) => toolSentence(t)).join(" · ")}</p>}
                {text && <p className="max-w-[62ch] whitespace-pre-wrap">{text}</p>}
              </div>
            );
          })}
        </div>
        <ContinueChat id={chat.id} />
      </main>
    </>
  );
}
