# Verification and performance

## Automated coverage

All eight backend tests passed using isolated schemas on portable MySQL Community Server 8.4.13 and SQLite auth and import fixtures. They run all three Alembic histories and exercise isolated tenant credentials, a provisioning retry after database creation, cross-tenant and branch authorization, staff access, source-backed catalogue publication, idempotent local product creation, stock adjustments under concurrent requests, and purchase rollback and reconciliation. The API test harness captures generated delivery codes in memory and supplies a test Redis implementation. It invokes the worker entry points directly for provisioning and contributions.

The Next.js production build compiles and type-checks the admin interface and same-origin API proxy. The local preview returned HTTP 200. Visual review remains pending because the browser automation connection was unavailable. Mobile TypeScript and Android and iOS JavaScript bundle checks are separate from signed native builds.

The backup and restore scripts encrypted a synthetic tenant dump with age and restored it into a separate MySQL 8.4 database. The verification query matched the original fixed-precision amount. Recovery with production storage, production keys and larger datasets remains pending.

The Windows launcher was tested separately with native MySQL 8.4, Redis, Mailpit, FastAPI, Celery and Next.js on loopback. A smoke test delivered email and mobile verification codes to Mailpit, signed in, provisioned a dedicated tenant through the Redis-backed queue, retrieved its first branch and authenticated to the admin proxy with MFA.

The Windows launcher also exports and serves the Expo user app. A Chromium smoke test opened its signup and sign-in screens and confirmed the backend responded on the same origin.

The production npm audit reported zero advisories in the Next.js admin dependencies. The mobile audit reported no high or critical advisories. It reported a moderate issue in the Expo fingerprint dependency chain. The audit tool's offered remediation would downgrade the Expo SDK. [npm advisory](https://github.com/advisories/GHSA-g3hv-75wg-m249)

## Performance

The search smoke test used Windows with 8 logical CPUs, MySQL 8.4.13, an in-process HTTP test client, a simulated Redis cache and one synthetic catalogue entry. Each run made 60 requests at concurrency 4.

| Search | p50 | p95 | p99 | Requests/sec | Errors |
| --- | ---: | ---: | ---: | ---: | ---: |
| Warm cache | 26.15 ms | 31.05 ms | 38.20 ms | 147.7 | 0 |
| Uncached | 40.31 ms | 51.13 ms | 53.10 ms | 95.9 | 0 |

Reproduce with `ERP_RUN_SEARCH_SMOKE=1` and `python -m pytest tests/test_mysql.py -s`. Production latency and capacity targets remain unmeasured. A production-scale benchmark needs a large catalogue, live networking and Redis, many active tenants, and CPU, memory and connection usage measurements.
