"use client";

import { type FormEvent, useState } from "react";
import { adminRequest, type Decision, type Source, type Submission } from "../lib/admin-api";
import { ErrorMessage } from "./AdminPrimitives";

const IDENTITY_FIELDS = [
  "name",
  "brand",
  "generic_name",
  "composition",
  "strength",
  "dosage_form",
  "manufacturer",
  "pack_size",
  "barcode",
] as const;

const createdAtFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "short",
  day: "2-digit",
  hour: "numeric",
  minute: "2-digit",
});

function ReviewForm({
  item,
  sources,
  resolve,
}: {
  item: Submission;
  sources: Source[];
  resolve: (value: object) => Promise<void>;
}) {
  const [decision, setDecision] = useState<Decision>("VERIFIED");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editIdentity, setEditIdentity] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(event.currentTarget);
    const input: Record<string, unknown> = { decision, evidence: form.get("evidence") };
    if (decision === "VERIFIED") input.source_id = form.get("source_id");
    if (decision === "DUPLICATE") input.master_medicine_id = form.get("master_medicine_id");
    if (editIdentity && (decision === "VERIFIED" || decision === "DUPLICATE")) {
      input.identity = {
        ...Object.fromEntries(
          IDENTITY_FIELDS.map((field) => [field, String(form.get(field) ?? "").trim() || null])
        ),
        aliases: item.identity.aliases ?? [],
      };
    }
    try {
      await resolve(input);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Review failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="review-form" onSubmit={submit}>
      <h2>{item.identity.name}</h2>
      <p>Submitted {createdAtFormat.format(new Date(item.created_at))}</p>
      {item.source_reference && <p>Source evidence · {item.source_reference}</p>}
      <dl className="facts">
        {IDENTITY_FIELDS.slice(1).map((field) => (
          <div key={field}>
            <dt>{field.replaceAll("_", " ")}</dt>
            <dd>{item.identity[field] || "Unknown"}</dd>
          </div>
        ))}
      </dl>
      {item.candidates.length > 0 && (
        <div className="candidates">
          <h3>Possible duplicates</h3>
          {item.candidates.map((candidate) => (
            <div className="stat-row" key={candidate.id}>
              <span>
                {candidate.name} ·{" "}
                {[candidate.manufacturer, candidate.strength, candidate.pack_size].filter(Boolean).join(" · ")}
              </span>
              <small>{candidate.id}</small>
            </div>
          ))}
        </div>
      )}
      <label>
        Decision
        <select value={decision} onChange={(event) => setDecision(event.target.value as Decision)}>
          <option value="VERIFIED">Verify and publish</option>
          <option value="DUPLICATE">Link to verified duplicate</option>
          <option value="CORRECTION_REQUIRED">Request correction</option>
          <option value="REJECTED">Reject submission</option>
        </select>
      </label>
      {decision === "VERIFIED" && (
        <label>
          Permissioned source
          <select name="source_id" required defaultValue={item.source_id ?? ""}>
            <option value="" disabled>
              Choose a source
            </option>
            {sources.map((source) => (
              <option value={source.id} key={source.id}>
                {source.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {decision === "DUPLICATE" && (
        <label>
          Verified master medicine ID
          <input name="master_medicine_id" list="candidate-medicines" required />
          <datalist id="candidate-medicines">
            {item.candidates.map((candidate) => (
              <option value={candidate.id} key={candidate.id}>
                {candidate.name}
              </option>
            ))}
          </datalist>
        </label>
      )}
      {(decision === "VERIFIED" || decision === "DUPLICATE") && (
        <>
          <label className="check">
            <input
              type="checkbox"
              checked={editIdentity}
              onChange={(event) => setEditIdentity(event.target.checked)}
            />
            Correct identity fields from evidence
          </label>
          {editIdentity && (
            <div className="facts">
              {IDENTITY_FIELDS.map((field) => (
                <label key={field}>
                  {field.replaceAll("_", " ")}
                  <input
                    name={field}
                    defaultValue={String(item.identity[field] ?? "")}
                    required={field === "name"}
                  />
                </label>
              ))}
            </div>
          )}
        </>
      )}
      <label>
        Evidence or reason
        <textarea name="evidence" minLength={8} maxLength={500} required rows={3} />
      </label>
      <ErrorMessage error={error} />
      <button disabled={busy || (decision === "VERIFIED" && sources.length === 0)} type="submit">
        {busy ? "Saving…" : "Save decision"}
      </button>
    </form>
  );
}

export function ReviewQueueSection({
  items,
  sources,
  reload,
}: {
  items: Submission[];
  sources: Source[];
  reload: () => Promise<void>;
}) {
  const [selected, setSelected] = useState("");
  const item = items.find((row) => row.id === selected) ?? items[0];

  if (!items.length || !item) {
    return (
      <section className="panel">
        <h2>No submissions waiting</h2>
        <p>New medicine contributions will appear here after processing.</p>
      </section>
    );
  }

  return (
    <div className="queue-grid">
      <section className="panel queue-list">
        <h2>Submissions</h2>
        {items.map((row) => (
          <button
            type="button"
            className={row.id === item.id ? "selected" : "quiet"}
            key={row.id}
            onClick={() => setSelected(row.id)}
          >
            <strong>{row.identity.name}</strong>
            <small>{row.status === "UNDER_REVIEW" ? "Under review" : "Pending"}</small>
          </button>
        ))}
      </section>
      <section className="panel">
        <ReviewForm
          key={item.id}
          item={item}
          sources={sources}
          resolve={async (input) => {
            await adminRequest("submissions/" + item.id + "/review", {
              method: "POST",
              body: JSON.stringify(input),
            });
            await reload();
          }}
        />
      </section>
    </div>
  );
}
