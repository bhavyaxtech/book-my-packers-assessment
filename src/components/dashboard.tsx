"use client";

import { useRef, useState } from "react";
import type { assignments } from "@/lib/queries";
import { message, post } from "./client";
import { useLive } from "./live";
import { Metrics, NotificationList, Pager, PendingList, Providers, Region, type Notifications, type Overview, type Pending } from "./monitor";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
type Assignments = Awaited<ReturnType<typeof assignments>>;

export function Dashboard() {
  const [filters, setFilters] = useState({ search: "", service: "", provider: "" });
  const leadsSection = useRef<HTMLElement>(null);
  const [page, setPage] = useState(1);
  const [pendingPage, setPendingPage] = useState(1);
  const [notificationPage, setNotificationPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>();
  const overview = useLive<Overview>("/api/dashboard", revision);
  const data = useLive<Assignments>(`/api/leads?${new URLSearchParams({ ...filters, page: String(page) })}`, revision);
  const pending = useLive<Pending>(`/api/allocations/pending?page=${pendingPage}`, revision);
  const notifications = useLive<Notifications>(`/api/notifications?page=${notificationPage}`, revision);

  async function retry(path: string, id: string) {
    setBusy(true);
    try {
      const result = await post(path, { id });
      setFeedback({ text: result.message, error: false });
      setRevision((value) => value + 1);
    } catch (error) {
      setFeedback({ text: message(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  return <div className="stack">
    <Region state={overview}>{(data) => <>
      <Metrics data={data} />
      <section aria-label="Provider quotas">
        <div className="section-head"><h2>Providers</h2><span className="muted compact">Monthly quota · UTC</span></div>
        <Providers data={data.providers} selected={filters.provider} onSelect={(provider) => {
          setFilters({ ...filters, provider });
          setPage(1);
          leadsSection.current?.focus();
        }} />
      </section>
    </>}</Region>
    <section className="panel" ref={leadsSection} tabIndex={-1}>
      <div className="section-head"><h2>Assigned leads</h2></div>
      <form key={filters.provider} className="filters" onSubmit={(event) => {
        event.preventDefault();
        const values = new FormData(event.currentTarget);
        setFilters({ search: String(values.get("search")), service: String(values.get("service")), provider: String(values.get("provider")) });
        setPage(1);
      }}>
        <label>Search<input name="search" defaultValue={filters.search} maxLength={100} placeholder="Customer name or mobile" /></label>
        <label>Service<select name="service" defaultValue={filters.service}><option value="">All services</option>
          {overview.data?.services.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>Provider<select name="provider" defaultValue={filters.provider}><option value="">All providers</option>
          {overview.data?.providers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <button className="button primary">Apply filters</button>
      </form>
      <Region state={data}>{(data) => <>
        {data.items.length ? <div className="table-scroll" tabIndex={0} aria-label="Assigned leads table">
          <table>
            <thead><tr><th>Provider</th><th>Customer</th><th>Mobile</th><th>City</th><th>Service</th><th>Description</th><th>Received</th></tr></thead>
            <tbody>{data.items.map(({ id, providerId, lead, createdAt }) => <tr key={id}>
              <td><strong>{providerId}</strong></td><td>{lead.name}</td><td>{lead.mobile}</td><td>{lead.city}</td>
              <td>{lead.service.name}</td><td className="details">{lead.description}</td><td className="time"><time dateTime={new Date(createdAt).toISOString()}>{dateFormat.format(new Date(createdAt))}</time></td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="muted">No assigned leads match these filters.</p>}
        <Pager page={page} total={data.total} size={data.pageSize} change={setPage} />
      </>}</Region>
    </section>
    <div aria-live="polite">{feedback && <p className={`notice ${feedback.error ? "error" : "success"}`}>{feedback.text}</p>}</div>
    <div className="two-columns">
      <section className="panel"><div className="section-head"><h2>Pending allocations</h2></div>
        <Region state={pending}>{(data) => <>
          <PendingList items={data.items} busy={busy} retry={(id) => void retry("/api/allocations/retry", id)} />
          <Pager page={pendingPage} total={data.total} size={data.pageSize} change={setPendingPage} />
        </>}</Region>
      </section>
      <section className="panel"><div className="section-head"><h2>Notification issues</h2></div>
        <Region state={notifications}>{(data) => <>
          <NotificationList items={data.items} busy={busy} retry={(id) => void retry("/api/notifications/retry", id)} />
          <Pager page={notificationPage} total={data.total} size={data.pageSize} change={setNotificationPage} />
        </>}</Region>
      </section>
    </div>
  </div>;
}
