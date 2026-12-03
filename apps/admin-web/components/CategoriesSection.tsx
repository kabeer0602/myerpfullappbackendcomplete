"use client";

import { type FormEvent, useState } from "react";
import { adminRequest, type Category } from "../lib/admin-api";
import { ErrorMessage } from "./AdminPrimitives";

export function CategoriesSection({
  items,
  reload,
}: {
  items: Category[];
  reload: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<Category>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await adminRequest("categories/" + encodeURIComponent(String(data.get("code"))), {
        method: "PUT",
        body: JSON.stringify({
          name: data.get("name"),
          name_hi: data.get("name_hi"),
          active: data.has("active"),
        }),
      });
      form.reset();
      setSelected(undefined);
      await reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Category could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overview-grid">
      <section className="panel">
        <h2>Onboarding categories</h2>
        {items.map((category) => (
          <div className="stat-row" key={category.code}>
            <span>
              <strong>{category.name}</strong>
              <small>{category.active ? "Active" : "Inactive"}</small>
            </span>
            <button className="quiet" onClick={() => setSelected(category)}>
              Edit
            </button>
          </div>
        ))}
      </section>
      <section className="panel">
        <form key={selected?.code ?? "new"} onSubmit={submit}>
          <h2>{selected ? "Edit category" : "Add category"}</h2>
          <label>
            Category code
            <input
              name="code"
              maxLength={32}
              pattern="[A-Za-z0-9_]+"
              readOnly={!!selected}
              defaultValue={selected?.code}
              required
            />
          </label>
          <label>
            English name
            <input name="name" defaultValue={selected?.name} maxLength={120} required />
          </label>
          <label>
            Hindi name
            <input name="name_hi" defaultValue={selected?.name_hi} maxLength={120} required />
          </label>
          <label className="check">
            <input name="active" type="checkbox" defaultChecked={selected?.active ?? true} /> Show during
            onboarding
          </label>
          <ErrorMessage error={error} />
          <button type="submit" disabled={busy}>
            Save category
          </button>
          {selected && (
            <button type="button" className="quiet" onClick={() => setSelected(undefined)}>
              Add another category
            </button>
          )}
        </form>
      </section>
    </div>
  );
}
