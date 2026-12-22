import type { Metadata } from "next";
import { cookies } from "next/headers";
import { AdminLogin, SignOut } from "@/components/admin";
import { TestPanel } from "@/components/test-panel";
import { hasSession, sessionCookie } from "@/lib/auth";

export const metadata: Metadata = { title: "Test tools" };

export default async function TestToolsPage() {
  if (!hasSession((await cookies()).get(sessionCookie)?.value)) return <AdminLogin title="Test tools" />;
  return <>
    <div className="page-head"><div><p className="eyebrow">Isolated sandbox</p><h1>Test tools</h1><p>Run concurrent requests, simulate payment webhooks, and inspect recovery states.</p></div><SignOut /></div>
    <TestPanel />
  </>;
}
