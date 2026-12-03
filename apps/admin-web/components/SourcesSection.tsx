"use client";

import { type FormEvent, useState } from "react";
import { adminRequest, type Source } from "../lib/admin-api";
import { ErrorMessage } from "./AdminPrimitives";

export function SourcesSection({ items, reload }: { items: Source[]; reload: () => Promise<void> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setBusy(true);
    setError("");
    try {
      await adminRequest("sources", {
        method: "POST",
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });
      form.reset();
      await reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Source could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overview-grid">
      <section className="panel">
        <h2>Registered sources</h2>
        {!items.length && <p>No active data sources.</p>}
        {items.map((source) => (
          <div className="source-row" key={source.id}>
            <strong>{source.name}</strong>
            <p>{source.reference}</p>
            <small>Permission reference · {source.permission_reference}</small>
          </div>
        ))}
      </section>
      <section className="panel">
        <form onSubmit={submit}>
          <h2>Register data source</h2>
          <label>
            Source name
            <input name="name" maxLength={120} required />
          </label>
          <label>
            Source reference
            <input name="reference" minLength={4} maxLength={500} required />
          </label>
          <label>
            Commercial permission reference
            <input name="permission_reference" minLength={4} maxLength={500} required />
          </label>
          <ErrorMessage error={error} />
          <button type="submit" disabled={busy}>
            Save source
          </button>
        </form>
      </section>
    </div>
  );
}
