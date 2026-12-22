"use client";

import { useState } from "react";
import { message, post } from "./client";
import { useLive } from "./live";
import { Metrics, NotificationList, PendingList, Providers, Region, type Notifications, type Overview, type Pending } from "./monitor";

type Sandbox = {
  overview: Overview; pending: Pending; notifications: Notifications;
  events: { id: string; eventType: string; outcome: string; payment: { providerId: string }; createdAt: string }[];
};

type Batch = { submitted: number; allocated: number; pending: number; duplicates: number; failures: number };

export function TestPanel() {
  const [serviceId, setService] = useState("s1");
  const [providerId, setProvider] = useState("P1");
  const [failDelivery, setFailDelivery] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [batch, setBatch] = useState<Batch>();
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>();
  const status = useLive<Sandbox>(`/api/test-tools?page=${page}`, revision);
  const disabled = busy || !status.data;

  async function act<T>(input: Record<string, unknown>) {
    setBusy(true);
    setFeedback(undefined);
    try {
      const result = await post<T>("/api/test-tools", input);
      setFeedback({ text: result.message, error: false });
      setRevision((value) => value + 1);
      return result.data;
    } catch (error) {
      setFeedback({ text: message(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  return <div className="stack">
    <div className="two-columns">
      <section className="panel stack">
        <h2>Generate leads</h2>
        <label>Service type<select value={serviceId} onChange={(event) => setService(event.target.value)}>
          {status.data?.overview.services.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label className="check"><input type="checkbox" checked={failDelivery} onChange={(event) => setFailDelivery(event.target.checked)} /> Simulate notification failure</label>
        <div className="actions">{[1, 10, 20].map((count) => <button key={count} type="button" className="button primary" disabled={disabled}
          onClick={async () => setBatch(await act<Batch>({ action: "generate", count, serviceId, failDelivery }))}>
          Generate {count === 1 ? "one lead" : `${count} concurrently`}
        </button>)}</div>
        {batch && <div className="notice" role="status">{batch.submitted} submitted · {batch.allocated} allocated · {batch.pending} pending · {batch.duplicates} duplicates · {batch.failures} failed</div>}
      </section>
      <section className="panel stack">
        <h2>Simulate payment</h2>
        <label>Provider<select value={providerId} onChange={(event) => setProvider(event.target.value)}>
          {status.data?.overview.providers.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <div className="actions">
          {Object.entries({ success: "Successful payment", failure: "Failed payment", duplicate: "Duplicate delivery", invalid: "Invalid signature" })
            .map(([scenario, label]) => <button key={scenario} type="button" className="button" disabled={disabled} onClick={async () => {
              const result = await act<{ first?: { outcome: string }; replay?: { duplicate: boolean }; rejected?: boolean }>({ action: "payment", scenario, providerId });
              if (result) setFeedback({ error: false, text: result.rejected
                ? "Invalid signature rejected. Payment remains pending."
                : `${result.first?.outcome ?? "Payment recorded"}${result.replay?.duplicate ? " · duplicate acknowledged without another reset" : ""}.` });
            }}>{label}</button>)}
        </div>
      </section>
    </div>
    <div aria-live="polite">
      {busy && <p role="status" className="muted">Running sandbox action…</p>}
      {feedback && <p className={`notice ${feedback.error ? "error" : "success"}`}>{feedback.text}</p>}
    </div>
    <Region state={status}>{(data) => <>
      <Metrics data={data.overview} />
      <section><div className="section-head"><h2>Sandbox provider quotas</h2></div><Providers data={data.overview.providers} /></section>
      <div className="two-columns">
        <section className="panel">
          <div className="section-head"><h2>Pending allocations · {data.pending.total}</h2></div>
          <PendingList items={data.pending.items} busy={busy} retry={async (id) => {
            const result = await act<{ status: string; reason: string | null }>({ action: "retry", operation: "allocation", id });
            if (result) setFeedback({ text: result.reason ?? "Lead allocated.", error: false });
          }} />
        </section>
        <section className="panel">
          <div className="section-head"><h2>Notification issues · {data.notifications.total}</h2></div>
          <NotificationList items={data.notifications.items} busy={busy} retry={async (id) => {
            const result = await act<{ status: string }>({ action: "retry", operation: "notification", id });
            if (result) setFeedback({ text: `Notification status ${result.status.toLowerCase()}.`, error: false });
          }} />
        </section>
      </div>
      <section className="panel">
        <div className="section-head"><h2>Webhook history</h2></div>
        {data.events.length ? <div className="table-scroll" tabIndex={0} aria-label="Webhook events table">
          <table><thead><tr><th>Event ID</th><th>Provider</th><th>Type</th><th>Outcome</th><th>Received</th></tr></thead>
            <tbody>{data.events.map((item) => <tr key={item.id}>
              <td>{item.id}</td><td>{item.payment.providerId}</td><td>{item.eventType}</td><td>{item.outcome}</td>
              <td>{new Date(item.createdAt).toLocaleString()}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="muted">No webhook events on this page.</p>}
        <div className="pager">
          <button className="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span className="compact muted">Page {page}</span>
          <button className="button" disabled={data.events.length < 8 && page * 8 >= Math.max(data.pending.total, data.notifications.total)}
            onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </section>
      <section className="panel stack">
        <div><h2>Clear sandbox data</h2><p className="muted">Deletes sandbox requests, payments, and notification history and resets its counters.</p></div>
        <form className="actions" onSubmit={async (event) => {
          event.preventDefault();
          if (await act({ action: "clear", confirmation })) {
            setConfirmation("");
            setBatch(undefined);
            setPage(1);
          }
        }}>
          <label>Type CLEAR SANDBOX<input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></label>
          <button className="button danger self-end" disabled={busy || confirmation !== "CLEAR SANDBOX"}>Clear sandbox</button>
        </form>
      </section>
    </>}</Region>
  </div>;
}
