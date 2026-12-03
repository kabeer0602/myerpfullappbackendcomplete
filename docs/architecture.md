# Smart Medical ERP architecture

## System and trust boundaries

```mermaid
flowchart LR
    Mobile[Expo app] --> API[FastAPI modular monolith]
    Admin[Next.js admin] --> API
    API --> Platform[(platform_db)]
    API --> Catalogue[(medicine_master_db)]
    API -->|Authorized membership and branch| Tenant[(Dedicated MySQL tenant database)]
    API --> Redis[(Redis rate limits and queues)]
    API --> Delivery[SMTP and SMS adapters]
    Redis --> Worker[Celery worker]
    Worker --> Catalogue
    Worker --> Tenant
    Redis --> Provisioner[Dedicated provisioning worker]
    Provisioner --> Platform
    Provisioner -->|Create database and restricted user| Tenant
```

The platform stores identity, memberships and tenant routing. Branches share their business database. Runtime tenant credentials grant only data access to one schema. A dedicated worker owns database creation and schema migrations. The request context resolves the business internally from membership and checks branch assignment and action permissions before operating on branch records.

## Database relationships

```mermaid
erDiagram
    USERS ||--o{ USER_SESSIONS : starts
    USER_SESSIONS ||--o{ REFRESH_TOKENS : rotates
    USERS ||--o{ BUSINESS_MEMBERS : holds
    BUSINESSES ||--o{ BUSINESS_MEMBERS : authorizes
    BUSINESS_CATEGORIES ||--o{ BUSINESSES : classifies
    BUSINESSES ||--|| TENANT_REGISTRY : routes
    BUSINESSES ||--|| TENANT_PROVISIONING_JOBS : provisions
    ROLES ||--o{ STAFF_PROFILES : grants
    STAFF_PROFILES ||--o{ USER_BRANCH_ASSIGNMENTS : receives
    BRANCHES ||--o{ USER_BRANCH_ASSIGNMENTS : scopes
    PRODUCTS ||--o{ INVENTORY_BATCHES : identifies
    BRANCHES ||--o{ INVENTORY_BATCHES : contains
    INVENTORY_BATCHES ||--o{ INVENTORY_MOVEMENTS : records
    BRANCHES ||--o{ PURCHASE_INVOICES : receives
    SUPPLIERS ||--o{ PURCHASE_INVOICES : issues
    PURCHASE_INVOICES ||--o{ PURCHASE_INVOICE_ITEMS : contains
    PURCHASE_INVOICES ||--o| SUPPLIER_LEDGER : posts
    INVENTORY_BATCHES ||--o{ PURCHASE_INVOICE_ITEMS : links
    PRODUCTS ||--o{ TRANSACTIONAL_OUTBOX : contributes
    MEDICINE_PRODUCTS ||--o{ MEDICINE_SUBMISSIONS : resolves
    MEDICINE_DATA_SOURCES ||--o{ MEDICINE_PRODUCTS : supports
```

User IDs and master medicine IDs that cross database boundaries are application references. MySQL foreign keys apply within each database.

Manual purchase posting uses one tenant transaction for the invoice, line snapshots, received stock, inventory movements, supplier payable, and balanced accounting entries. The supplier invoice number and financial year prevent duplicate posting. The application stores recorded invoice taxes as fixed-precision amounts supplied by the operator. GST rule calculation and reconciliation are pending.

## Migrations and recovery

Platform, catalogue and tenant schemas use separate Alembic histories. Upgrade the platform and catalogue before starting API workers. Provisioning upgrades the tenant schema before seeding defaults and verifying runtime credentials. Preserve encrypted generated credentials across retries. Serialize attempts per tenant and record failures for retry. Change shared schemas with expand-and-contract revisions so existing clients can continue to operate during rollout. On tenant migration failure, leave the recorded revision unchanged and inspect the isolated database before retrying. Test restore to an isolated server before replacing a live tenant. A failed provisioning run never deletes tenant data.

## Security and integrations

Use Argon2id, short-lived JWT access, opaque hashed refresh tokens, Redis rate limits and purpose-bound OTP challenges. Store mobile refresh tokens in SecureStore. Require active sessions and business membership on protected endpoints. Restrict admin access separately from business membership. Keep production SMS, SMTP, JWT, OTP, database encryption and database credentials out of Git. Use TLS for production client and service links and encrypted backups with separately managed keys. Store uploaded documents separately from product data under narrowly scoped access policies.

External dependencies include an SMS provider with approved India sender configuration, authenticated email delivery, licensed medicine data, object storage, OCR and speech providers, Razorpay credentials, FCM credentials, and Android and iOS signing accounts. Record dataset permission, provenance and edition before importing or publishing identity fields. Regulatory, pharmacy and tax review is required for deployment workflows.

## Offline synchronization contract

Assign stable UUIDs to public entities. An eventual sync command carries `command_id`, `idempotency_key`, `device_id`, `business_id`, `branch_id`, `kind`, `created_at`, and a versioned payload. Enqueue and update the local pending record atomically. On receipt, reauthorize the user, device, tenant, branch and entitlement, then commit the idempotency receipt and effect in one tenant transaction. Return a recorded result on safe retry. User-actionable conflicts include revoked access, insufficient stock and an idempotency key reused with a changed payload. Download changes by server cursor. Keep provisional invoices visibly pending until the server allocates the final invoice number. Scope and clean encrypted offline data by user and business.
