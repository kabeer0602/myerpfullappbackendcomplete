import type { Section, Summary } from "../lib/admin-api";
import { Metric } from "./AdminPrimitives";

export function OverviewSection({
  summary,
  navigate,
}: {
  summary: Summary;
  navigate: (section: Section) => void;
}) {
  return (
    <>
      <div className="metric-grid">
        <Metric label="Registered businesses" value={summary.businesses} />
        <Metric label="Active businesses" value={summary.active_businesses} />
        <Metric label="User accounts" value={summary.users} />
        <Metric label="Verified medicines" value={summary.medicines} />
      </div>
      <div className="overview-grid">
        <section className="panel">
          <h2>Medicine review</h2>
          <p>Review product identity and evidence before publishing to the central catalogue.</p>
          <div className="stat-row">
            <span>Pending submissions</span>
            <strong>{summary.pending_submissions}</strong>
          </div>
          <button onClick={() => navigate("Review queue")}>Open review queue</button>
        </section>
        <section className="panel">
          <h2>Business provisioning</h2>
          <p>Monitor dedicated database setup for recently registered businesses.</p>
          <div className="stat-row">
            <span>In progress</span>
            <strong>{summary.provisioning}</strong>
          </div>
          <div className="stat-row">
            <span>Failed</span>
            <strong>{summary.provisioning_failed}</strong>
          </div>
        </section>
      </div>
    </>
  );
}
