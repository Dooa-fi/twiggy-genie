import { redirect } from "next/navigation";
import { LogOut } from "@/components/account/log-out";
import { OrderHistory } from "@/components/account/order-history";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { getUser } from "@/lib/http";
import { orderCalendar } from "@/lib/order-calendar";
import { listOrders } from "@/lib/orders";

export const metadata = { title: "Your orders" };

export default async function AccountPage() {
  const user = await getUser();
  if (!user) redirect("/");
  const orders = await listOrders(user, 1000);

  return (
    <>
      <header className="flex items-center gap-1 px-3 py-3 sm:px-6">
        <Logo />
        <p className="ml-auto truncate px-2 text-[15px] text-muted"><span className="max-sm:sr-only">{user.email}</span></p>
        <ThemeToggle />
        <LogOut />
      </header>
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
        <OrderHistory weeks={orderCalendar(orders)} orders={orders} />
      </main>
    </>
  );
}
