import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export const metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <>
      <header className="flex items-center gap-1 px-3 py-3 sm:px-6"><Logo /><span className="ml-auto" /><ThemeToggle /></header>
      <main className="mx-auto max-w-xl px-4 py-24 text-center">
        <p className="text-sm font-semibold tracking-wide text-muted uppercase">404</p>
        <h1 className="mt-2 text-3xl">This page isn&rsquo;t on the menu</h1>
        <p className="mt-3 text-muted">The link may be mistyped, or a group order link may have expired. Ask the host for a new one.</p>
        <Link href="/" className="btn-primary mt-8">Back to Genie</Link>
      </main>
    </>
  );
}
