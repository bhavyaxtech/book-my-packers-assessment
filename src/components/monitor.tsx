"use client";

import type { ReactNode } from "react";
import type { dashboard, notificationIssues, pending } from "@/lib/queries";

export type Overview = Awaited<ReturnType<typeof dashboard>>;
export type Pending = Awaited<ReturnType<typeof pending>>;
export type Notifications = Awaited<ReturnType<typeof notificationIssues>>;

export function Metrics({ data }: { data: Overview }) {
  const metrics = [
    ["Total requests", data.leadCount], ["Allocated leads", data.allocatedCount],
    ["Pending allocation", data.pendingCount], ["Notification issues", data.notificationCount],
  ];
  return <div className="metrics">{metrics.map(([label, value]) => <div className="panel metric" key={label}><span className="muted">{label}</span><strong>{value}</strong></div>)}</div>;
}

export function Providers({ data, selected, onSelect }: {
  data: Overview["providers"]; selected?: string; onSelect?: (id: string) => void;
}) {
  if (!data.length) return <p className="muted">No providers are configured.</p>;
  return <div className="provider-grid">{data.map((provider) => (
    <article className={`panel provider-card ${selected === provider.id ? "selected" : ""}`} key={provider.id}>
      <div className="provider-head"><h3>{provider.name}</h3><Status value={provider.active ? "Active" : "Inactive"} /></div>
      <p className="muted compact">{provider.services.map((service) => service.name).join(" · ")}</p>
      <progress value={provider.allocated} max={provider.quota} aria-label={`${provider.name} monthly quota`} />
      <p className="compact"><strong>{provider.allocated} / {provider.quota}</strong> this month · {provider.remaining} left</p>
      <p className="compact">Total leads received <strong>{provider.totalReceived}</strong></p>
      <p className="compact">Subscription <Status value={provider.subscription} /></p>
      <p className="compact muted">Subscription allowance left {provider.allowance}</p>
      {onSelect && <button type="button" className="button" aria-pressed={selected === provider.id}
        onClick={() => onSelect(provider.id)}>View leads</button>}
    </article>
  ))}</div>;
}

export function Status({ value }: { value: string }) {
  return <span className={`status ${value.toLowerCase()}`}>{value.toLowerCase().replace(/^./, (letter) => letter.toUpperCase())}</span>;
}

export function Pager({ page, total, size, change }: { page: number; total: number; size: number; change: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / size));
  return <div className="pager">
    <button type="button" className="button" disabled={page <= 1} onClick={() => change(page - 1)}>Previous</button>
    <span className="muted compact">Page {page} of {pages} · {total} records</span>
    <button type="button" className="button" disabled={page >= pages} onClick={() => change(page + 1)}>Next</button>
  </div>;
}

export function Region<T>({ state, children }: {
  state: { data?: T; error?: string }; children: (data: T) => ReactNode;
}) {
  return <>
    {state.error && <p role="alert" className="notice error">{state.error}</p>}
    {state.data ? children(state.data) : !state.error && <p role="status" className="muted">Loading…</p>}
  </>;
}

export function PendingList({ items, retry, busy }: {
  items: Pending["items"]; retry: (id: string) => void; busy: boolean;
}) {
  if (!items.length) return <p className="muted">No pending leads on this page.</p>;
  return <div className="list">{items.map((lead) => <div key={lead.id} className="list-row">
    <div><h3>{lead.name} · {lead.service.name}</h3><p className="muted compact">{lead.reason}</p><p className="compact muted">{lead.id}</p></div>
    <button type="button" className="button" disabled={busy} onClick={() => retry(lead.id)}>Retry allocation</button>
  </div>)}</div>;
}

export function NotificationList({ items, retry, busy }: {
  items: Notifications["items"]; retry: (id: string) => void; busy: boolean;
}) {
  if (!items.length) return <p className="muted">No failed or queued notifications on this page.</p>;
  return <div className="list">{items.map((log) => <div key={log.id} className="list-row">
    <div><h3>{log.assignment.providerId} <Status value={log.status} /></h3>
      <p className="muted compact">{log.attempts[0]?.detail ?? "Awaiting delivery."} · {log.attemptCount} attempts</p>
      <p className="compact muted">{log.assignment.leadId}</p></div>
    <button type="button" className="button" disabled={busy} onClick={() => retry(log.id)}>Retry notification</button>
  </div>)}</div>;
}
