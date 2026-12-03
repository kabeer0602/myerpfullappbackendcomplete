import logging
import re
import secrets
import ssl
from datetime import timedelta

from cryptography.fernet import Fernet
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

from app.database.base import now
from app.database.migrate import sync_dsn, upgrade
from app.database.platform import Business, BusinessMember, PlatformAudit, ProvisioningJob, TenantMigration, TenantRegistry
from app.database.runtime import tenant_dsn
from app.database.tenant import Branch, BranchAssignment, BusinessSettings, InvoiceSequence, Permission, Role, RolePermission, StaffProfile
from app.modules.businesses.service import PERMISSIONS

log = logging.getLogger(__name__)


def engine(dsn, config):
    options = {"ssl": ssl.create_default_context(cafile=config.mysql_ca)} if config.mysql_ca else {}
    return create_engine(sync_dsn(dsn), poolclass=NullPool, hide_parameters=True, connect_args=options)


def registry_for(db, business_id, admin_dsn, config):
    registry = db.get(TenantRegistry, business_id)
    if not registry:
        suffix = business_id.replace("-", "")
        if not re.fullmatch("[a-f0-9]{32}", suffix):
            raise ValueError("Invalid business ID")
        password = secrets.token_urlsafe(36)
        cipher = Fernet(config.tenant_key.get_secret_value().encode())
        url = make_url(admin_dsn)
        registry = TenantRegistry(
            business_id=business_id, database_name=f"medical_tenant_{suffix}", database_user=f"med_{suffix[:28]}",
            credential=cipher.encrypt(password.encode()).decode(), host=url.host, port=url.port or 3306,
        )
        db.add(registry)
    return registry


def update_status(db, business, job, status, failure=None):
    business.status = status
    job.status = status
    job.updated_at = now()
    job.failure_code = failure
    db.add(PlatformAudit(subject_id=business.id, action=f"provisioning_{status.lower()}"))
    db.commit()


def create_database(conn, registry, config, password):
    name = registry.database_name
    user = registry.database_user
    host = config.tenant_account_host
    if not re.fullmatch(r"medical_tenant_[a-f0-9]{32}", name) or not re.fullmatch(r"med_[a-f0-9]{28}", user):
        raise ValueError("Invalid tenant registry")
    if not re.fullmatch(r"[a-zA-Z0-9.:%_-]{1,255}", host):
        raise ValueError("Invalid tenant account host")
    conn.execute(text(f"CREATE DATABASE IF NOT EXISTS `{name}` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"))
    account = f"'{user}'@'{host}'"
    tls = " REQUIRE SSL" if config.mysql_ca else ""
    conn.execute(text(f"CREATE USER IF NOT EXISTS {account} IDENTIFIED BY :password{tls}"), {"password": password})
    if tls:
        conn.execute(text(f"ALTER USER {account} REQUIRE SSL"))
    # MySQL treats underscores in schema GRANT patterns as single-character wildcards.
    escaped = name.replace("_", "\\_")
    conn.execute(text(f"GRANT SELECT, INSERT, UPDATE, DELETE ON `{escaped}`.* TO {account}"))


def seed(connection, registration, owner_id):
    with Session(bind=connection, join_transaction_mode="rollback_only") as db:
        if db.get(BusinessSettings, 1) is not None:
            return
        db.add(BusinessSettings(id=1, settings=registration))
        for role in PERMISSIONS:
            db.add(Role(code=role, name=role.replace("_", " ").title()))
        existing_permissions = set(db.scalars(select(Permission.code)))
        for code in sorted({code for codes in PERMISSIONS.values() for code in codes} - existing_permissions):
            db.add(Permission(code=code))
        branches = [Branch(**details) for details in (registration["first_branch"], *registration.get("additional_branches", []))]
        db.add_all(branches)
        db.flush()
        for role, codes in PERMISSIONS.items():
            for code in codes:
                db.add(RolePermission(role_code=role, permission_code=code))
        db.add(StaffProfile(user_id=owner_id, role_code="owner"))
        db.flush()
        for branch in branches:
            db.add(BranchAssignment(user_id=owner_id, branch_id=branch.id))
            db.add(InvoiceSequence(branch_id=branch.id, financial_year=registration["financial_year"],
                                   prefix=registration["invoice_prefix"]))
        db.commit()


def pending_ids(config):
    platform = engine(config.platform_dsn.get_secret_value(), config)
    try:
        with Session(platform) as db:
            stale = now() - timedelta(minutes=10)
            return list(db.scalars(
                select(ProvisioningJob.business_id).where(
                    (ProvisioningJob.status == "PENDING")
                    | (ProvisioningJob.status.in_(("PROVISIONING", "MIGRATING")) & (ProvisioningJob.updated_at < stale))
                ).order_by(ProvisioningJob.updated_at).limit(20)
            ))
    finally:
        platform.dispose()


def provision(config, business_id):
    if config.provisioner_dsn is None:
        raise RuntimeError("Provisioning DSN is required")
    admin_dsn = config.provisioner_dsn.get_secret_value()
    platform = engine(config.platform_dsn.get_secret_value(), config)
    administrative = engine(admin_dsn, config)
    try:
        with administrative.connect() as conn, Session(platform, expire_on_commit=False) as db:
            lock = f"erp-provision-{business_id}"
            if conn.scalar(text("SELECT GET_LOCK(:name, 0)"), {"name": lock}) != 1:
                return False
            try:
                job = db.get(ProvisioningJob, business_id)
                business = db.get(Business, business_id)
                if not job or not business:
                    return False
                if job.status == "ACTIVE":
                    return True
                if job.status not in ("PENDING", "PROVISIONING", "MIGRATING"):
                    return False
                try:
                    registry = registry_for(db, business_id, admin_dsn, config)
                    job.attempts += 1
                    update_status(db, business, job, "PROVISIONING")
                    user_url = tenant_dsn(registry, config, driver="pymysql")
                    create_database(conn, registry, config, user_url.password)
                    update_status(db, business, job, "MIGRATING")
                    tenant_url = sync_dsn(admin_dsn).set(database=registry.database_name)
                    migrator = engine(tenant_url, config)
                    runtime = engine(user_url, config)
                    try:
                        with migrator.begin() as migration:
                            revision = upgrade("tenant", migration)
                        owner_id = db.scalar(select(BusinessMember.user_id).where(
                            BusinessMember.business_id == business_id, BusinessMember.owner.is_(True)
                        ))
                        if not owner_id:
                            raise ValueError("Provisioning requires a business owner")
                        with migrator.begin() as connection:
                            seed(connection, business.registration, owner_id)
                        with runtime.connect() as connection:
                            if not connection.scalar(select(Branch.id).limit(1)):
                                raise RuntimeError("Provisioned branch missing")
                    finally:
                        migrator.dispose()
                        runtime.dispose()
                    registry.revision = revision
                    if db.get(TenantMigration, (business_id, revision)) is None:
                        db.add(TenantMigration(business_id=business_id, revision=revision))
                    update_status(db, business, job, "ACTIVE")
                    return True
                except Exception as exc:
                    db.rollback()
                    log.error("Tenant provisioning failed business_id=%s error_type=%s", business_id, type(exc).__name__)
                    # Preserve the generated identity and retry idempotent steps.
                    business = db.get(Business, business_id)
                    job = db.get(ProvisioningJob, business_id)
                    if business and job:
                        update_status(db, business, job, "FAILED", type(exc).__name__)
                    return False
            finally:
                conn.execute(text("SELECT RELEASE_LOCK(:name)"), {"name": lock})
    finally:
        administrative.dispose()
        platform.dispose()
