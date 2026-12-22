"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, message, post } from "./client";

export function AdminLogin({ title }: { title: string }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <section className="login panel stack">
      <div><p className="eyebrow">Admin access</p><h2>{title}</h2><p className="muted">Sign in with your configured access key.</p></div>
      <form className="stack" onSubmit={async (event) => {
        event.preventDefault();
        const key = new FormData(event.currentTarget).get("key");
        setBusy(true);
        setError("");
        try {
          await post("/api/admin/session", { key });
          router.refresh();
        } catch (error) {
          setError(message(error));
        } finally {
          setBusy(false);
        }
      }}>
        <label>Access key<input name="key" type="password" autoComplete="current-password" required maxLength={512} /></label>
        {error && <p className="notice error" role="alert">{error}</p>}
        <button className="button primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </section>
  );
}

export function SignOut() {
  const router = useRouter();
  const [error, setError] = useState("");
  return <div>
    <button type="button" className="button" onClick={async () => {
      try {
        await api("/api/admin/session", { method: "DELETE" });
        router.refresh();
      } catch (error) {
        setError(message(error));
      }
    }}>Sign out</button>
    {error && <p className="error-text" role="alert">{error}</p>}
  </div>;
}
