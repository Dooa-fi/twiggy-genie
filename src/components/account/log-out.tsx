"use client";

import { useRouter } from "next/navigation";
import { authClient } from "@/lib/auth-client";

export function LogOut() {
  const router = useRouter();
  const logOut = () => authClient.signOut().finally(() => { router.replace("/"); router.refresh(); });
  return <button onClick={logOut} className="btn-bar">Log out</button>;
}
