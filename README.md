# Smart Medical ERP

A mobile-first medical store ERP for India. The monorepo contains a FastAPI service, an Expo Android and iOS app, and a Next.js operations panel.

The current build covers account access, business onboarding, dedicated MySQL tenant databases, branch and staff access, medicine catalogue review, batch inventory, and manual purchase posting. See [implementation status](IMPLEMENTATION_STATUS.md) for remaining MVP requirements.

## Project structure

```text
erp/
├── apps/
│   ├── admin-web/             # Next.js platform operations console
│   │   ├── app/               # App Router pages & /api/admin same-origin BFF proxy
│   │   ├── components/        # Modular admin views (Login, Overview, Queue, Sources, Categories)
│   │   └── lib/               # Typed HTTP client with single-flight token refresh
│   └── mobile/                # Expo SDK 58 / React Native mobile app
│       └── src/
│           ├── core/          # API client, refresh lock, platform-aware token storage
│           ├── components/    # Shared UI primitives, SVG surfaces, animated launch screen
│           └── features/      # auth/, businesses/, verticals/{retail,goods,garage}
├── backend/                   # FastAPI multi-tenant API, Alembic migrations, Celery workers, tests
├── docs/                      # Architecture, OpenAPI spec, Postman collections, verification notes
├── infrastructure/            # Docker MySQL init & Nginx reverse-proxy examples
└── scripts/                   # Local Windows runtime launcher, Android launcher, cache cleanup
```

## Workspace commands

- `npm run start:local` / `npm run stop:local` — start or stop local MySQL, Redis, Mailpit, FastAPI, Celery, and Admin Web on Windows.
- `npm run start:android` — ensure the local backend is running, boot the `SmartERP_API36` Android emulator (or use a connected USB phone), and launch the Expo mobile app.
- `npm run typecheck` — run strict TypeScript checks across `apps/mobile` and `apps/admin-web`.
- `npm run admin:build` — run the Next.js production webpack build.
- `npm run clean:cache` — prune temporary browser/smoke caches under `.cache/` while keeping the portable local runtime intact (`clean:deep` also removes `.next`, `.expo`, and Android native build caches).

## Project structure

```text
erp/
├── apps/
│   ├── admin-web/             # Next.js platform operations console
│   │   ├── app/               # App Router pages & /api/admin same-origin BFF proxy
│   │   ├── components/        # Modular admin views (Login, Overview, Queue, Sources, Categories)
│   │   └── lib/               # Typed HTTP client with single-flight token refresh
│   └── mobile/                # Expo SDK 58 / React Native mobile app
│       └── src/
│           ├── core/          # API client, refresh lock, platform-aware token storage
│           ├── components/    # Shared UI primitives, SVG surfaces, animated launch screen
│           └── features/      # auth/, businesses/, verticals/{retail,goods,garage}
├── backend/                   # FastAPI multi-tenant API, Alembic migrations, Celery workers, tests
├── docs/                      # Architecture, OpenAPI spec, Postman collections, verification notes
├── infrastructure/            # Docker MySQL init & Nginx reverse-proxy examples
└── scripts/                   # Local Windows runtime launcher, backup/restore, cache cleanup
```

## Workspace commands

- `npm run start:local` / `npm run stop:local` — start or stop local MySQL, Redis, Mailpit, FastAPI, Celery, and Admin Web on Windows.
- `npm run typecheck` — run strict TypeScript checks across `apps/mobile` and `apps/admin-web`.
- `npm run admin:build` — run the Next.js production webpack build.
- `npm run clean:cache` — prune temporary browser/smoke caches under `.cache/` while keeping the portable local runtime intact (`clean:deep` also removes `.next`, `.expo`, and Android native build caches).

## Run locally on Windows

From the repository root, start the local development stack in PowerShell. The launcher uses an existing Python virtual environment or creates one with Python 3.12 or uv. It downloads and verifies the pinned portable Windows binaries when needed.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\start-local.ps1
```

The launcher starts MySQL, Redis, the Mailpit inbox, FastAPI, the background worker and scheduler, and the admin panel. It builds and serves the ERP user app at [localhost:8000](http://localhost:8000). Open it to sign up, sign in, and use the business screens from the browser. Browser sessions last for the current page. The inbox receives both development email and mobile verification codes. Local databases, credentials and logs are in the ignored `.erp-local` directory.

Keep the launcher terminal open. Press Ctrl+C to stop it, or run this from another terminal in the repository root.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\start-local.ps1 -Stop
```

To authorize the first administrator, sign up and verify the account, then supply the authenticator's Base32 key at the hidden prompt.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\start-local.ps1 -AdminEmail admin@example.com
```

For an Android emulator, leave the stack running and open a second PowerShell window. Start the emulator in Android Studio before starting Expo.

```powershell
$node24 = (Resolve-Path '.\.cache\runtime\node-v24.22.3-win-x64').Path
$env:Path = "$node24;$env:Path"
Set-Location .\apps\mobile
npm.cmd ci
npm.cmd start -- --android
```

## Docker Compose setup

With Docker Compose and a Python 3.12 environment, install the secret generator dependency, create a local environment file, and start the stack.

```sh
python -m pip install cryptography==46.0.7
python scripts/init-dev-env.py
docker compose up --build
```

The services stay on loopback by default.

| Service | Local address |
| --- | --- |
| FastAPI Swagger | http://localhost:8000/docs |
| Admin workspace | http://localhost:3000 |
| Development verification inbox | http://localhost:8025 |

Register through the mobile app or Swagger. Email and simulated SMS delivery go to the local mail inbox, and the API verifies the generated codes using its normal challenge logic. The development delivery adapter is blocked by production configuration.

To authorize the first admin, register and verify an account, then run the command below from an administrator-controlled terminal. Enrol the same independently generated, unique base32 secret in the administrator's authenticator before signing in. The command reads the secret from a hidden prompt.

```sh
docker compose exec api python -m app.manage assign-admin admin@example.com
```

## Android and iOS

Use Node.js 24 LTS. From `apps/mobile` run `npm ci` and `npm start`. The Android emulator defaults to `http://10.0.2.2:8000`. The iOS simulator defaults to `http://localhost:8000`. For a physical device, set `EXPO_PUBLIC_API_URL` in `apps/mobile/.env.local` and make the API reachable at that address. Packaged production builds require an HTTPS API URL.

`npm run android` builds a local Android development client with the Android SDK and JDK. `npm run ios` builds the iOS development client on macOS with Xcode. Configure signing identities and provisioning profiles before producing distribution binaries.

## Catalogue data and privacy

The catalogue starts empty. Register sources with documented commercial reuse permission before importing data. The CSV and XLSX staging CLI validates file rows and submits eligible records for human review. Each community contribution contains product identity fields only. Private products stay within their business database.

```sh
cd backend
python -m app.modules.medicines.import_catalogue permitted-source.csv \
  --source SOURCE_UUID --evidence "Source edition or document reference" --errors row-errors.jsonl
```

Add `--apply` and supply a new error-report path to stage valid rows. See [data sources](docs/catalogue-sources.md) for the approval workflow.

## Verification

From `backend`, install `requirements-dev.txt` and run `python -m pytest -q`. Set `ERP_TEST_MYSQL` to an **isolated, disposable** MySQL 8.4 instance to include integration tests. The test fixture creates temporary platform, catalogue, and tenant schemas and accounts. Dispose of the test instance afterward.

Use `npm run typecheck` in the mobile app and `npm run build` in the admin app. The mobile Expo export verifies the JavaScript bundles. An Android or iOS distribution build also requires its platform toolchain and signing.

- [System architecture, ER diagram and sync contract](docs/architecture.md)
- [API contracts and mobile flows](docs/api-and-mobile.md)
- [Generated OpenAPI](docs/openapi.json)
- [Postman collection](<docs/Smart Medical ERP.postman_collection.json>)
- [Deployment and data recovery](docs/deployment.md)
- [Verification and performance results](docs/verification.md)
