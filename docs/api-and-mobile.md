# API contracts and mobile flows

The API uses `/api/v1`. Successful responses return the resource or result directly. Errors include `detail` and an `X-Request-ID` response header. Protected calls use `Authorization: Bearer <access_token>`. OpenAPI is generated from the running service.

| Method and route | Behaviour |
| --- | --- |
| `POST /auth/signup` | Register an account and initiate email and mobile verification |
| `POST /auth/challenges` | Request a purpose-bound code for account verification, mobile login or recovery |
| `POST /auth/verify` | Consume a verification or login code |
| `POST /auth/login` | Sign in with a mobile number or email and password |
| `POST /auth/reset-password` | Consume a recovery code and revoke sessions |
| `POST /auth/refresh` | Rotate the refresh token |
| `GET /auth/sessions` | List active devices |
| `DELETE /auth/sessions/{id}` | Revoke one session |
| `DELETE /auth/sessions` | Revoke all sessions |
| `POST /auth/deactivate` | Confirm the current password, deactivate the account and revoke devices |
| `GET /business-categories` and `GET /business-types` | Load onboarding options |
| `GET /businesses` and `POST /businesses` | List authorized businesses and save a draft |
| `PATCH /businesses/{id}` | Update an owned draft |
| `POST /businesses/{id}/activate` | Submit or retry provisioning |
| `GET /businesses/{id}/branches` | List authorized active branches |
| `GET /businesses/{id}/staff` and `PUT /businesses/{id}/staff` | List or assign verified user accounts |
| `GET /businesses/{id}/products` | Search the business product catalogue |
| `POST /businesses/{id}/products` | Add a product from master or create one manually |
| `GET /medicines/search` | Find verified master medicines |
| `GET /businesses/{id}/batches` and `POST /businesses/{id}/batches` | List and receive batches by branch |
| `POST /businesses/{id}/batches/{batch_id}/adjustments` | Adjust stock and append a movement |
| `GET /businesses/{id}/inventory/stock-alerts` | Find low or out-of-stock products with configured reorder points |
| `GET /businesses/{id}/suppliers` and `POST /businesses/{id}/suppliers` | Search or add suppliers |
| `GET /businesses/{id}/purchases` and `POST /businesses/{id}/purchases` | List or post branch purchases |
| `GET /businesses/{id}/suppliers/{supplier_id}/ledger` | List recorded purchase obligations |
| `POST /admin/login` | Sign in with password and authenticator code |
| `GET /admin/submissions` | Review the central contributions queue |
| `POST /admin/submissions/{id}/review` | Record a decision and its evidence |

```mermaid
flowchart TD
    Splash --> Welcome --> Language --> Login
    Login --> Signup --> VerifyEmail --> VerifyMobile --> Login
    Login --> MobileCode --> Businesses
    Login --> ForgotPassword --> ResetPassword --> Login
    Login --> Businesses
    Businesses --> Category --> Type --> Register --> Provisioning --> Branches
    Businesses --> Branches --> Workspace
    Workspace --> Products --> Search --> AddFromMaster
    Search --> ManualProduct
    Workspace --> Profile --> Sessions
```

Draft registration sends only entered fields. Activation requires complete details. The mobile app polls provisioning while it is pending and shows a retry action after failure. Context changes clear tenant-scoped query state from the active view. The initial workspace exposes only working modules.
