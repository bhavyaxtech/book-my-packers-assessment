"use client";

import { useEffect, useState } from "react";
import { leadInput } from "@/lib/validation";
import { api, message, post, RequestError } from "./client";

type Service = { id: string; name: string };
type LeadResult = { id: string; status: "ALLOCATED" | "PENDING" };

export function LeadForm() {
  const [services, setServices] = useState<Service[]>();
  const [selectedService, setSelectedService] = useState("");
  const [serviceError, setServiceError] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string[] | undefined>>({});
  const [result, setResult] = useState<LeadResult>();
  useEffect(() => {
    const controller = new AbortController();
    api<Service[]>("/api/services", { signal: controller.signal }).then(({ data }) => {
      setServices(data);
      if (!data.length) setServiceError("No services are available.");
    }).catch((error) => {
      if (!controller.signal.aborted) setServiceError(message(error));
    });
    return () => controller.abort();
  }, [reload]);

  const serviceId = selectedService || services?.[0]?.id || "";

  const fieldProps = (key: string) => ({
    name: key, required: true, "aria-invalid": !!fields[key],
    "aria-describedby": fields[key] ? `${key}-error` : undefined,
  });
  const fieldError = (key: string) => fields[key] && <span className="field-error" id={`${key}-error`}>{fields[key]?.[0]}</span>;

  if (result) return <section className="panel stack" aria-live="polite">
    <div><h2>Request received</h2><p className="muted">{result.status === "ALLOCATED" ? "Your request was assigned to three providers." : "Your request is pending provider availability."}</p></div>
    <p className="notice success">Reference ID <strong>{result.id}</strong></p>
    <div><button className="button" onClick={() => setResult(undefined)}>Submit another request</button></div>
  </section>;

  return <form className="panel form-grid" noValidate onSubmit={async (event) => {
    event.preventDefault();
    setError("");
    setFields({});
    const parsed = leadInput.safeParse(Object.fromEntries(new FormData(event.currentTarget)));
    if (!parsed.success) {
      setFields(parsed.error.flatten().fieldErrors);
      setError("Check the highlighted fields.");
      return;
    }
    setBusy(true);
    try {
      const { data } = await post<LeadResult>("/api/leads", parsed.data);
      setResult(data);
      setSelectedService("");
    } catch (error) {
      if (error instanceof RequestError) setFields(error.fields);
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }}>
    <label>Customer name<input {...fieldProps("name")} placeholder="e.g. Diya Rao" autoComplete="name" maxLength={100} />{fieldError("name")}</label>
    <label>Mobile number<input {...fieldProps("mobile")} placeholder="e.g. +91 98765 43210" type="tel" autoComplete="tel" maxLength={32} />{fieldError("mobile")}</label>
    <label>City<input {...fieldProps("city")} placeholder="e.g. Hyderabad" autoComplete="address-level2" maxLength={100} />{fieldError("city")}</label>
    <label>Service type<select {...fieldProps("serviceId")} value={serviceId} disabled={!services?.length}
      onChange={(event) => setSelectedService(event.target.value)}>
      <option value="" disabled>{services ? "Choose a service" : "Loading services…"}</option>
      {services?.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
    </select>{fieldError("serviceId")}</label>
    {serviceError && <div className="full actions"><p className="error-text" role="alert">{serviceError}</p><button type="button" className="button" onClick={() => { setServiceError(""); setReload(reload + 1); }}>Retry</button></div>}
    <label className="full">Description<textarea {...fieldProps("description")} placeholder="Describe the work and any scheduling preferences." rows={4} maxLength={2000} />{fieldError("description")}</label>
    {error && <p className="notice error full" role="alert">{error}</p>}
    <div className="full"><button className="button primary" disabled={busy || !services?.length}>{busy ? "Submitting…" : "Submit request"}</button></div>
  </form>;
}
