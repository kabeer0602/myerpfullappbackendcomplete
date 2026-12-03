# Implementation status

This checkout contains a development build. The production MVP in the brief remains open.

| Phase | Working in this checkout | Remaining |
| --- | --- | --- |
| 1 · Foundation and authentication | Signup, mobile and email verification, password and mobile-code login, recovery, refresh rotation, device revocation, account deactivation, draft onboarding, business modes, dedicated MySQL provisioning, branch selection, staff access and administrator MFA | Live-provider testing, final terms and privacy text, licence and logo attachments, staff invitations and custom role editing, native device testing |
| 2 · Central medicines | Indexed and full-text search, bounded typo fallback, central-to-local copying, private products, community outbox, candidate review, approval and local linking, permissioned CSV/XLSX staging | Licensed production data, source-specific feeds, XLS, full regulatory and tax classification, history-preserving master merges, catalogue-scale benchmarks |
| 3 · Inventory | Branch-scoped batches, opening stock, stock adjustments, expiry and low-stock views, unit multipliers and movement records | Product editing, stock reservations, transfers, periodic alert delivery, stock audit and valuation |
| 4 · Billing and purchases | Manual multi-line purchase posting with supplier records, invoice history, stock intake, supplier payable entries and balanced purchase postings | Retail and wholesale POS, payments, reversals, returns, GST invoice workflow, customer records and reports |
| 5 · Automation | Deferred | Invoice OCR, PDF extraction, speech and voice actions, operational import/export |
| 6 · Offline and multi-branch | Branch assignment and authorization | SQLite and FTS, offline billing and products, synchronization, conflict resolution and stock transfers |
| 7 · Accounting | Balanced postings for manual purchases | Cash book, general expenses, supplier payments, GST and financial reporting, daily closing |
| 8 · SaaS and admin | Administrator sign-in with MFA, totals, categories, data sources and medicine review | Subscriptions, entitlements, Razorpay, push notifications, support tooling and full tenant operations |
| 9 · Production | Docker and CI definitions, API and deployment documentation, tested encrypted restore on a synthetic MySQL tenant | Full Compose smoke test, signed mobile builds, production recovery drills, performance and security validation, regulatory review and pilot |

See [verification results](docs/verification.md) for the environments and coverage.
