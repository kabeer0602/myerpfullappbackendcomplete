from datetime import datetime

from sqlalchemy import Boolean, ForeignKey, Index, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column as col

from .base import PlatformBase as Base, now, uid


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    full_name: Mapped[str] = col(String(120))
    email: Mapped[str] = col(String(254), unique=True)
    mobile: Mapped[str] = col(String(16), unique=True)
    password_hash: Mapped[str] = col(String(255))
    email_verified_at: Mapped[datetime | None]
    mobile_verified_at: Mapped[datetime | None]
    terms_accepted_at: Mapped[datetime] = col(default=now)
    privacy_accepted_at: Mapped[datetime] = col(default=now)
    active: Mapped[bool] = col(Boolean, default=True)
    created_at: Mapped[datetime] = col(default=now)


class UserSession(Base):
    __tablename__ = "user_sessions"
    __table_args__ = (Index("ix_sessions_user_revoked", "user_id", "revoked_at"),)

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    user_id: Mapped[str] = col(ForeignKey("users.id"))
    device_name: Mapped[str] = col(String(120))
    created_at: Mapped[datetime] = col(default=now)
    last_used_at: Mapped[datetime] = col(default=now)
    expires_at: Mapped[datetime]
    revoked_at: Mapped[datetime | None]
    admin_mfa_at: Mapped[datetime | None]


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    digest: Mapped[str] = col(String(64), primary_key=True)
    session_id: Mapped[str] = col(ForeignKey("user_sessions.id"), index=True)
    consumed_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = col(default=now)


class OtpVerification(Base):
    __tablename__ = "otp_verifications"
    __table_args__ = (UniqueConstraint("user_id", "purpose"),)

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    user_id: Mapped[str] = col(ForeignKey("users.id"))
    purpose: Mapped[str] = col(String(24))
    digest: Mapped[str] = col(String(64))
    attempts: Mapped[int] = col(Integer, default=0)
    issued_at: Mapped[datetime] = col(default=now)
    expires_at: Mapped[datetime]
    consumed_at: Mapped[datetime | None]


class BusinessCategory(Base):
    __tablename__ = "business_categories"

    code: Mapped[str] = col(String(32), primary_key=True)
    name: Mapped[str] = col(String(120))
    name_hi: Mapped[str] = col(String(120))
    active: Mapped[bool] = col(Boolean, default=True)


class Business(Base):
    __tablename__ = "businesses"

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    name: Mapped[str] = col(String(160))
    category_code: Mapped[str | None] = col(ForeignKey("business_categories.code"))
    business_type: Mapped[str | None] = col(String(12))
    status: Mapped[str] = col(String(16), index=True, default="DRAFT")
    plan_code: Mapped[str | None] = col(String(32))
    subscription_status: Mapped[str] = col(String(16), default="NONE")
    subscription_expires_at: Mapped[datetime | None]
    registration: Mapped[dict] = col(JSON, default=dict)
    created_at: Mapped[datetime] = col(default=now)
    updated_at: Mapped[datetime] = col(default=now, onupdate=now)


class SubscriptionPlan(Base):
    __tablename__ = "subscription_plans"

    code: Mapped[str] = col(String(32), primary_key=True)
    name: Mapped[str] = col(String(120))
    name_hi: Mapped[str] = col(String(120))
    description: Mapped[str] = col(String(255), default="")
    interval: Mapped[str] = col(String(16))
    amount_paise: Mapped[int] = col(Integer, default=0)
    duration_days: Mapped[int] = col(Integer, default=30)
    is_free: Mapped[bool] = col(Boolean, default=False)
    active: Mapped[bool] = col(Boolean, default=True)
    sort_order: Mapped[int] = col(Integer, default=0)
    updated_at: Mapped[datetime] = col(default=now, onupdate=now)


class PaymentOrder(Base):
    __tablename__ = "payment_orders"
    __table_args__ = (
        Index("ix_payment_orders_business_status", "business_id", "status"),
    )

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    business_id: Mapped[str | None] = col(ForeignKey("businesses.id"), index=True)
    user_id: Mapped[str | None] = col(ForeignKey("users.id"), index=True)
    plan_code: Mapped[str | None] = col(String(32))
    razorpay_order_id: Mapped[str] = col(String(64), unique=True)
    razorpay_payment_id: Mapped[str | None] = col(String(64), unique=True)
    razorpay_signature: Mapped[str | None] = col(String(128))
    payment_method: Mapped[str | None] = col(String(24))
    amount_paise: Mapped[int] = col(Integer)
    currency: Mapped[str] = col(String(8), default="INR")
    receipt: Mapped[str] = col(String(64))
    status: Mapped[str] = col(String(16), index=True, default="CREATED")
    failure_reason: Mapped[str | None] = col(String(255))
    verified_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = col(default=now)


class BusinessMember(Base):
    __tablename__ = "business_members"
    __table_args__ = (Index("ix_members_user_active", "user_id", "active"),)

    business_id: Mapped[str] = col(ForeignKey("businesses.id"), primary_key=True)
    user_id: Mapped[str] = col(ForeignKey("users.id"), primary_key=True)
    owner: Mapped[bool] = col(Boolean, default=False)
    active: Mapped[bool] = col(Boolean, default=True)


class TenantRegistry(Base):
    __tablename__ = "tenant_registry"

    business_id: Mapped[str] = col(ForeignKey("businesses.id"), primary_key=True)
    database_name: Mapped[str] = col(String(64), unique=True)
    database_user: Mapped[str] = col(String(32), unique=True)
    credential: Mapped[str] = col(Text)
    host: Mapped[str] = col(String(255))
    port: Mapped[int] = col(Integer)
    revision: Mapped[str | None] = col(String(32))


class ProvisioningJob(Base):
    __tablename__ = "tenant_provisioning_jobs"

    business_id: Mapped[str] = col(ForeignKey("businesses.id"), primary_key=True)
    status: Mapped[str] = col(String(16), index=True, default="PENDING")
    attempts: Mapped[int] = col(Integer, default=0)
    updated_at: Mapped[datetime] = col(default=now, onupdate=now)
    failure_code: Mapped[str | None] = col(String(80))


class TenantMigration(Base):
    __tablename__ = "tenant_migration_history"

    business_id: Mapped[str] = col(ForeignKey("businesses.id"), primary_key=True)
    revision: Mapped[str] = col(String(32), primary_key=True)
    applied_at: Mapped[datetime] = col(default=now)


class PlatformAdmin(Base):
    __tablename__ = "platform_admins"

    user_id: Mapped[str] = col(ForeignKey("users.id"), primary_key=True)
    active: Mapped[bool] = col(Boolean, default=True)
    totp_credential: Mapped[str] = col(Text)
    totp_last_step: Mapped[int | None]


class PlatformAudit(Base):
    __tablename__ = "platform_audit_logs"

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    actor_id: Mapped[str | None] = col(ForeignKey("users.id"), index=True)
    action: Mapped[str] = col(String(64))
    subject_id: Mapped[str | None] = col(String(36))
    created_at: Mapped[datetime] = col(default=now)
