"use client";

import { type FormEvent, useState } from "react";
import { adminRequest, type Admin } from "../lib/admin-api";
import { Brand, ErrorMessage } from "./AdminPrimitives";

export function LoginView({ onLogin }: { onLogin: (user: Admin) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      onLogin(await adminRequest<Admin>("login", { method: "POST", body: JSON.stringify(data) }));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="signin">
      <section className="sign-intro">
        <Brand />
        <div>
          <h1>Smart Medical ERP</h1>
          <p>Manage business onboarding, medicine catalogue reviews, and data sources.</p>
        </div>
        <span>Administrator access</span>
      </section>
      <section className="sign-form">
        <form onSubmit={login}>
          <h2>Sign in</h2>
          <label>
            Email or mobile number
            <input name="identifier" autoComplete="username" required />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
          <label>
            Authenticator code
            <input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required />
          </label>
          <ErrorMessage error={error} />
          <button disabled={busy} type="submit">
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}
