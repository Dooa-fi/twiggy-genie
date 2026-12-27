import { GroupView } from "@/components/group/group-view";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { notFound } from "next/navigation";
import { AppError } from "@/lib/errors";
import { linkIsLive, viewGroup } from "@/lib/group";
import { getUser } from "@/lib/http";

export const metadata = { title: "Group order" };

export default async function GroupPage({ params }: PageProps<"/group/[code]">) {
  const { code } = await params;
  if (!(await linkIsLive(code))) notFound();
  const user = await getUser();
  const group = user && await viewGroup(code, user).catch((e) => { if (e instanceof AppError) return e; throw e; });
  if (group instanceof AppError && group.code === "GROUP_EXPIRED") notFound();

  return (
    <>
      <header className="flex items-center gap-1 px-3 py-3 sm:px-6"><Logo /><span className="ml-auto" /><ThemeToggle /></header>
      {group instanceof AppError
        ? <main className="mx-auto max-w-2xl px-4 py-10"><h1 className="text-2xl">{group.message}</h1></main>
        : <GroupView key={user?.id ?? "guest"} code={code} initial={group} />}
    </>
  );
}
