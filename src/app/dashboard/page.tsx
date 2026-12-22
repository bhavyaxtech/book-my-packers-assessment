import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AdminLogin, SignOut } from "@/components/admin";
import { Dashboard } from "@/components/dashboard";
import { hasSession, sessionCookie } from "@/lib/auth";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  if (!hasSession((await cookies()).get(sessionCookie)?.value)) return <AdminLogin title="Provider dashboard" />;
  return <>
    <div className="page-head">
      <div><p className="eyebrow">Operations</p><h1>Provider dashboard</h1><p>Monitor capacity, review assignments, and recover pending work. Updates every 5 seconds.</p></div>
      <SignOut />
    </div>
    <Dashboard />
  </>;
}
