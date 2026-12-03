const inCountFormat = new Intl.NumberFormat("en-IN");

export function Mark() {
  return (
    <span className="mark" aria-hidden="true">
      <span />
    </span>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <Mark />
      <span>
        Smart Medical ERP<small>Platform administration</small>
      </span>
    </div>
  );
}

export function ErrorMessage({ error }: { error: string }) {
  return error ? (
    <p className="error" role="alert">
      {error}
    </p>
  ) : null;
}

export function Metric({ label, value }: { label: string; value: number }) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{inCountFormat.format(value)}</strong>
    </div>
  );
}
