"use client";

import { type FormEvent, useState } from "react";
import {
  adminRequest,
  type PaymentRecord,
  type PlanInterval,
  type SubscriptionPlan,
} from "../lib/admin-api";
import { ErrorMessage } from "./AdminPrimitives";

const inrFormat = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2,
});

export function PlansBillingSection({
  plans,
  payments,
  reload,
}: {
  plans: SubscriptionPlan[];
  payments: PaymentRecord[];
  reload: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<SubscriptionPlan | undefined>(plans[0]);
  const [isFree, setIsFree] = useState<boolean>(selected?.is_free ?? false);
  const [interval, setInterval] = useState<PlanInterval>(selected?.interval ?? "MONTHLY");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function choosePlan(plan?: SubscriptionPlan) {
    setSelected(plan);
    setIsFree(plan?.is_free ?? false);
    setInterval(plan?.interval ?? "MONTHLY");
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const code = String(form.get("code") ?? "").trim();
    const rupees = Number(form.get("amount_inr") ?? 0);
    const amountPaise = isFree ? 0 : Math.round(rupees * 100);
    try {
      await adminRequest("plans/" + encodeURIComponent(code), {
        method: "PUT",
        body: JSON.stringify({
          name: form.get("name"),
          name_hi: form.get("name_hi"),
          description: form.get("description") ?? "",
          interval,
          amount_paise: amountPaise,
          duration_days: Number(form.get("duration_days") ?? 30),
          is_free: isFree,
          active: form.has("active"),
          sort_order: Number(form.get("sort_order") ?? 10),
        }),
      });
      await reload();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Plan could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="overview-grid">
        <section className="panel">
          <h2>Subscription plans</h2>
          <p>
            Active offers &amp; pricing: ₹1 1-Month Trial Offer, ₹199 Monthly, and ₹2,388 Yearly
            (₹199 × 12) via Razorpay UPI &amp; Card (plus optional Admin Free starter).
          </p>
          {plans.map((plan) => (
            <div className="stat-row" key={plan.code}>
              <span>
                <strong>
                  {plan.name} · {plan.is_free ? "FREE (1 shop)" : inrFormat.format(plan.amount_inr)}
                </strong>
                <small>
                  {plan.interval} · {plan.duration_days} days · {plan.active ? "Active" : "Paused"}
                </small>
              </span>
              <button type="button" className="quiet" onClick={() => choosePlan(plan)}>
                Edit
              </button>
            </div>
          ))}
        </section>

        <section className="panel">
          <form key={selected?.code ?? "new"} onSubmit={submit}>
            <h2>{selected ? `Edit plan: ${selected.code}` : "Add plan"}</h2>
            <label>
              Plan code
              <input
                name="code"
                maxLength={32}
                pattern="[A-Za-z0-9_-]+"
                readOnly={!!selected}
                defaultValue={selected?.code ?? ""}
                required
              />
            </label>
            <label>
              English name
              <input name="name" defaultValue={selected?.name ?? ""} maxLength={120} required />
            </label>
            <label>
              Hindi name
              <input name="name_hi" defaultValue={selected?.name_hi ?? ""} maxLength={120} required />
            </label>
            <label>
              Description
              <input name="description" defaultValue={selected?.description ?? ""} maxLength={255} />
            </label>
            <label>
              Billing cycle
              <select value={interval} onChange={(e) => setInterval(e.target.value as PlanInterval)}>
                <option value="TRIAL">TRIAL (1-Month Offer)</option>
                <option value="MONTHLY">MONTHLY</option>
                <option value="YEARLY">YEARLY</option>
                <option value="FREE">FREE (1 Free Plan allowance)</option>
              </select>
            </label>
            <label>
              Price (₹ INR)
              <input
                name="amount_inr"
                type="number"
                min={0}
                step="1"
                defaultValue={isFree ? 0 : selected?.amount_inr ?? 199}
                readOnly={isFree}
                required
              />
            </label>
            <label>
              Duration (days)
              <input
                name="duration_days"
                type="number"
                min={1}
                max={3650}
                defaultValue={selected?.duration_days ?? (interval === "YEARLY" ? 365 : 30)}
                required
              />
            </label>
            <label>
              Sort order
              <input
                name="sort_order"
                type="number"
                min={0}
                max={1000}
                defaultValue={selected?.sort_order ?? 10}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={isFree}
                onChange={(e) => {
                  setIsFree(e.target.checked);
                  if (e.target.checked) setInterval("FREE");
                }}
              />{" "}
              Mark as the single Free Plan allowance (₹0)
            </label>
            <label className="check">
              <input name="active" type="checkbox" defaultChecked={selected?.active ?? true} /> Active
              during shop setup
            </label>
            <ErrorMessage error={error} />
            <button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save plan"}
            </button>
            {selected && (
              <button type="button" className="quiet" onClick={() => choosePlan(undefined)}>
                Add another plan
              </button>
            )}
          </form>
        </section>
      </div>

      <section className="panel">
        <h2>Recent Razorpay orders &amp; activations</h2>
        {!payments.length && <p>No subscription orders recorded yet.</p>}
        {payments.map((payment) => (
          <div className="stat-row" key={payment.id}>
            <span>
              <strong>
                {payment.business_name || payment.business_id || "Direct checkout"} ·{" "}
                {inrFormat.format(payment.amount_inr)} ({payment.plan_code ?? "custom"})
              </strong>
              <small>
                {payment.payment_method ?? "RAZORPAY"} · {payment.razorpay_order_id}
                {payment.razorpay_payment_id ? ` · ${payment.razorpay_payment_id}` : ""}
              </small>
            </span>
            <strong>{payment.status}</strong>
          </div>
        ))}
      </section>
    </div>
  );
}
