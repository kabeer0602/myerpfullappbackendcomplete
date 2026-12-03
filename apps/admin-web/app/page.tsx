"use client";

import { useCallback, useEffect, useState } from "react";
import { Brand, ErrorMessage } from "../components/AdminPrimitives";
import { CategoriesSection } from "../components/CategoriesSection";
import { LoginView } from "../components/LoginView";
import { OverviewSection } from "../components/OverviewSection";
import { PlansBillingSection } from "../components/PlansBillingSection";
import { ReviewQueueSection } from "../components/ReviewQueueSection";
import { SourcesSection } from "../components/SourcesSection";
import {
  adminRequest,
  RequestError,
  type Admin,
  type Category,
  type PaymentRecord,
  type Section,
  type Source,
  type Submission,
  type SubscriptionPlan,
  type Summary,
} from "../lib/admin-api";

const TABS: { id: Section; glyph: string }[] = [
  { id: "Overview", glyph: "◫" },
  { id: "Review queue", glyph: "▤" },
  { id: "Data sources", glyph: "▱" },
  { id: "Business categories", glyph: "⊞" },
  { id: "Plans & billing", glyph: "₹" },
];

export default function Home() {
  const [admin, setAdmin] = useState<Admin | null>();
  const [section, setSection] = useState<Section>("Overview");
  const [summary, setSummary] = useState<Summary>();
  const [sources, setSources] = useState<Source[]>([]);
  const [queue, setQueue] = useState<Submission[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void adminRequest<Admin>("me")
      .then(setAdmin)
      .catch(() => setAdmin(null));
  }, []);

  const load = useCallback(async (current: Section) => {
    setBusy(true);
    setError("");
    try {
      if (current === "Overview") {
        setSummary(await adminRequest<Summary>("summary"));
      } else if (current === "Review queue") {
        const [items, permitted] = await Promise.all([
          adminRequest<Submission[]>("submissions"),
          adminRequest<Source[]>("sources"),
        ]);
        setQueue(items);
        setSources(permitted);
      } else if (current === "Data sources") {
        setSources(await adminRequest<Source[]>("sources"));
      } else if (current === "Business categories") {
        setCategories(await adminRequest<Category[]>("categories"));
      } else if (current === "Plans & billing") {
        const [planRows, paymentRows] = await Promise.all([
          adminRequest<SubscriptionPlan[]>("plans"),
          adminRequest<PaymentRecord[]>("payments"),
        ]);
        setPlans(planRows);
        setPayments(paymentRows);
      }
    } catch (failure) {
      if (failure instanceof RequestError && failure.status === 401) {
        setAdmin(null);
      } else {
        setError(failure instanceof Error ? failure.message : "Could not load the page.");
      }
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (admin) void load(section);
  }, [admin, section, load]);

  if (admin === undefined) {
    return (
      <main className="loading">
        <Brand />
        <p>Checking your session…</p>
      </main>
    );
  }
  if (!admin) {
    return (
      <LoginView
        onLogin={(user) => {
          setSection("Overview");
          setSummary(undefined);
          setAdmin(user);
        }}
      />
    );
  }

  const navigate = (current: Section) => {
    if (current !== section) setSection(current);
    else void load(current);
  };

  return (
    <div className="shell">
      <aside>
        <Brand />
        <nav aria-label="Administration">
          {TABS.map(({ id, glyph }) => (
            <button
              key={id}
              type="button"
              aria-current={section === id ? "page" : undefined}
              onClick={() => navigate(id)}
            >
              <span aria-hidden="true">{glyph}</span>
              {id}
            </button>
          ))}
        </nav>
        <div className="account">
          <strong>{admin.full_name}</strong>
          <small>{admin.email}</small>
          <button
            className="quiet"
            onClick={() =>
              void adminRequest("logout", { method: "POST" })
                .then(() => setAdmin(null))
                .catch((failure) => setError(failure.message))
            }
          >
            Sign out
          </button>
        </div>
      </aside>
      <main className="content">
        <header>
          <div>
            <p>Platform administration</p>
            <h1>{section}</h1>
          </div>
          <button className="quiet" onClick={() => void load(section)} disabled={busy}>
            {busy ? "Refreshing…" : "Refresh"}
          </button>
        </header>
        <ErrorMessage error={error} />
        {section === "Overview" && summary && <OverviewSection summary={summary} navigate={navigate} />}
        {section === "Review queue" && !busy && !error && (
          <ReviewQueueSection items={queue} sources={sources} reload={() => load(section)} />
        )}
        {section === "Data sources" && <SourcesSection items={sources} reload={() => load(section)} />}
        {section === "Business categories" && (
          <CategoriesSection items={categories} reload={() => load(section)} />
        )}
        {section === "Plans & billing" && !busy && (
          <PlansBillingSection plans={plans} payments={payments} reload={() => load(section)} />
        )}
      </main>
    </div>
  );
}
