from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Index, Integer, JSON, Numeric, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column as col

from .base import TenantBase as Base, now, uid


class BusinessSettings(Base):
    __tablename__ = "business_settings"

    id: Mapped[int] = col(Integer, primary_key=True, autoincrement=False)
    settings: Mapped[dict] = col(JSON)


class Branch(Base):
    __tablename__ = "branches"

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    name: Mapped[str] = col(String(120))
    code: Mapped[str] = col(String(16), unique=True)
    address: Mapped[str] = col(String(400))
    active: Mapped[bool] = col(Boolean, default=True)
    created_at: Mapped[datetime] = col(default=now)


class Role(Base):
    __tablename__ = "roles"

    code: Mapped[str] = col(String(40), primary_key=True)
    name: Mapped[str] = col(String(120))


class Permission(Base):
    __tablename__ = "permissions"

    code: Mapped[str] = col(String(60), primary_key=True)


class RolePermission(Base):
    __tablename__ = "role_permissions"

    role_code: Mapped[str] = col(ForeignKey("roles.code"), primary_key=True)
    permission_code: Mapped[str] = col(ForeignKey("permissions.code"), primary_key=True)


class StaffProfile(Base):
    __tablename__ = "staff_profiles"

    user_id: Mapped[str] = col(String(36), primary_key=True)
    role_code: Mapped[str] = col(ForeignKey("roles.code"))
    active: Mapped[bool] = col(Boolean, default=True)


class BranchAssignment(Base):
    __tablename__ = "user_branch_assignments"

    user_id: Mapped[str] = col(ForeignKey("staff_profiles.user_id"), primary_key=True)
    branch_id: Mapped[str] = col(ForeignKey("branches.id"), primary_key=True)


class InvoiceSequence(Base):
    __tablename__ = "invoice_sequences"

    branch_id: Mapped[str] = col(ForeignKey("branches.id"), primary_key=True)
    financial_year: Mapped[int] = col(Integer, primary_key=True)
    prefix: Mapped[str] = col(String(16))
    last_number: Mapped[int] = col(Integer, default=0)


class Product(Base):
    __tablename__ = "products"

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    master_medicine_id: Mapped[str | None] = col(String(36), unique=True)
    name: Mapped[str] = col(String(160))
    search_name: Mapped[str] = col(String(200), index=True)
    barcode: Mapped[str | None] = col(String(32), index=True)
    identity: Mapped[dict[str, Any]] = col(JSON)
    private: Mapped[bool] = col(Boolean, default=False)
    contribution_status: Mapped[str | None] = col(String(24))
    created_by: Mapped[str] = col(String(36))
    created_at: Mapped[datetime] = col(default=now)


class OutboxEvent(Base):
    __tablename__ = "transactional_outbox"
    __table_args__ = (Index("ix_outbox_ready", "status", "available_at"),)

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    product_id: Mapped[str] = col(ForeignKey("products.id"), unique=True)
    identity: Mapped[dict] = col(JSON)
    status: Mapped[str] = col(String(16), default="PENDING")
    attempts: Mapped[int] = col(Integer, default=0)
    available_at: Mapped[datetime] = col(default=now)


class IdempotencyRecord(Base):
    __tablename__ = "idempotency_records"
    __table_args__ = (UniqueConstraint("actor_id", "operation", "request_key"),)

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    actor_id: Mapped[str] = col(String(36))
    operation: Mapped[str] = col(String(48))
    request_key: Mapped[str] = col(String(36))
    payload_hash: Mapped[str] = col(String(64))
    result_id: Mapped[str] = col(String(36))


class ProductUnit(Base):
    __tablename__ = "product_units"
    __table_args__ = (CheckConstraint("base_units >= 1", name="positive_multiplier"),)

    product_id: Mapped[str] = col(ForeignKey("products.id"), primary_key=True)
    label: Mapped[str] = col(String(48), primary_key=True)
    base_units: Mapped[int] = col(Integer)


class InventoryBatch(Base):
    __tablename__ = "inventory_batches"
    __table_args__ = (
        UniqueConstraint("branch_id", "product_id", "batch_number", "expiry_date"),
        Index("ix_batch_branch_expiry", "branch_id", "expiry_date", "id"),
        Index("ix_batch_product_branch_expiry", "product_id", "branch_id", "expiry_date"),
        CheckConstraint("base_units >= 0", name="nonnegative_stock"),
        CheckConstraint("reserved_base_units >= 0 AND reserved_base_units <= base_units", name="valid_reserved_stock"),
    )

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    branch_id: Mapped[str] = col(ForeignKey("branches.id"))
    product_id: Mapped[str] = col(ForeignKey("products.id"))
    batch_number: Mapped[str] = col(String(64))
    expiry_date: Mapped[date]
    manufacture_date: Mapped[date | None]
    purchase_price: Mapped[Decimal] = col(Numeric(14, 2))
    mrp: Mapped[Decimal] = col(Numeric(14, 2))
    retail_price: Mapped[Decimal | None] = col(Numeric(14, 2))
    wholesale_price: Mapped[Decimal | None] = col(Numeric(14, 2))
    base_units: Mapped[int] = col(Integer)
    reserved_base_units: Mapped[int] = col(Integer, default=0, server_default="0")
    created_at: Mapped[datetime] = col(default=now)
    updated_at: Mapped[datetime] = col(default=now, onupdate=now)


class InventoryMovement(Base):
    __tablename__ = "inventory_movements"
    __table_args__ = (Index("ix_movements_batch_time", "batch_id", "created_at"),)

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    branch_id: Mapped[str] = col(ForeignKey("branches.id"), index=True)
    batch_id: Mapped[str] = col(ForeignKey("inventory_batches.id"))
    kind: Mapped[str] = col(String(32))
    delta: Mapped[int] = col(Integer)
    balance: Mapped[int] = col(Integer)
    reason: Mapped[str | None] = col(String(300))
    created_by: Mapped[str] = col(String(36))
    created_at: Mapped[datetime] = col(default=now)


class StockRule(Base):
    __tablename__ = "stock_alerts"
    __table_args__ = (CheckConstraint("reorder_point >= 0", name="nonnegative_reorder"),)

    branch_id: Mapped[str] = col(ForeignKey("branches.id"), primary_key=True)
    product_id: Mapped[str] = col(ForeignKey("products.id"), primary_key=True)
    reorder_point: Mapped[int] = col(Integer)


class Supplier(Base):
    __tablename__ = "suppliers"

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    name: Mapped[str] = col(String(160), index=True)
    details: Mapped[dict] = col(JSON)
    active: Mapped[bool] = col(Boolean, default=True)
    created_at: Mapped[datetime] = col(default=now)


class PurchaseInvoice(Base):
    __tablename__ = "purchase_invoices"
    __table_args__ = (
        UniqueConstraint("supplier_id", "financial_year", "invoice_number"),
        Index("ix_purchase_branch_date", "branch_id", "invoice_date"),
    )

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    branch_id: Mapped[str] = col(ForeignKey("branches.id"))
    supplier_id: Mapped[str] = col(ForeignKey("suppliers.id"))
    supplier_name: Mapped[str] = col(String(160))
    invoice_number: Mapped[str] = col(String(64))
    invoice_date: Mapped[date]
    financial_year: Mapped[int]
    net_amount: Mapped[Decimal] = col(Numeric(14, 2))
    tax_amount: Mapped[Decimal] = col(Numeric(14, 2))
    total: Mapped[Decimal] = col(Numeric(14, 2))
    notes: Mapped[str] = col(String(500), default="", server_default="")
    created_by: Mapped[str] = col(String(36))
    created_at: Mapped[datetime] = col(default=now)


class PurchaseLine(Base):
    __tablename__ = "purchase_invoice_items"

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    invoice_id: Mapped[str] = col(ForeignKey("purchase_invoices.id"), index=True)
    branch_id: Mapped[str] = col(ForeignKey("branches.id"))
    product_id: Mapped[str] = col(ForeignKey("products.id"))
    product_name: Mapped[str] = col(String(160))
    batch_id: Mapped[str] = col(ForeignKey("inventory_batches.id"))
    batch_number: Mapped[str] = col(String(64))
    expiry_date: Mapped[date]
    manufacture_date: Mapped[date | None]
    quantity: Mapped[int]
    free_quantity: Mapped[int]
    unit_label: Mapped[str | None] = col(String(48))
    multiplier: Mapped[int]
    purchase_rate: Mapped[Decimal] = col(Numeric(14, 2))
    mrp_per_base_unit: Mapped[Decimal] = col(Numeric(14, 2))
    discount_amount: Mapped[Decimal] = col(Numeric(14, 2))
    tax_amount: Mapped[Decimal] = col(Numeric(14, 2))
    base_units: Mapped[int]


class SupplierLedger(Base):
    __tablename__ = "supplier_ledger"
    __table_args__ = (Index("ix_supplier_ledger_branch_date", "supplier_id", "branch_id", "posted_on"),)

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    branch_id: Mapped[str] = col(ForeignKey("branches.id"))
    supplier_id: Mapped[str] = col(ForeignKey("suppliers.id"))
    invoice_id: Mapped[str] = col(ForeignKey("purchase_invoices.id"), unique=True)
    increase: Mapped[Decimal] = col(Numeric(14, 2))
    posted_on: Mapped[date]


class AccountingEntry(Base):
    __tablename__ = "accounting_entries"
    __table_args__ = (
        Index("ix_accounting_branch_date", "branch_id", "posted_on"),
        CheckConstraint("(debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)", name="single_side"),
    )

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    branch_id: Mapped[str] = col(ForeignKey("branches.id"))
    reference_id: Mapped[str] = col(String(36), index=True)
    account: Mapped[str] = col(String(48))
    debit: Mapped[Decimal] = col(Numeric(14, 2))
    credit: Mapped[Decimal] = col(Numeric(14, 2))
    posted_on: Mapped[date]


class WorkshopJob(Base):
    __tablename__ = "workshop_jobs"
    __table_args__ = (Index("ix_workshop_branch_status", "branch_id", "status", "scheduled_on"),)

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    branch_id: Mapped[str] = col(ForeignKey("branches.id"))
    title: Mapped[str] = col(String(160))
    customer: Mapped[str] = col(String(120))
    customer_mobile: Mapped[str | None] = col(String(24))
    vehicle_type: Mapped[str] = col(String(8))
    vehicle_number: Mapped[str] = col(String(24))
    vehicle_model: Mapped[str] = col(String(100))
    status: Mapped[str] = col(String(16))
    scheduled_on: Mapped[date]
    next_service_on: Mapped[date | None]
    notes: Mapped[str] = col(String(500))
    created_by: Mapped[str] = col(String(36))
    created_at: Mapped[datetime] = col(default=now)
    updated_at: Mapped[datetime] = col(default=now, onupdate=now)


class Sale(Base):
    __tablename__ = "sales"
    __table_args__ = (
        UniqueConstraint("branch_id", "financial_year", "number"),
        Index("ix_sales_branch_day", "branch_id", "sold_on", "created_at"),
    )

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    branch_id: Mapped[str] = col(ForeignKey("branches.id"))
    financial_year: Mapped[int]
    number: Mapped[int]
    invoice_number: Mapped[str] = col(String(40))
    customer: Mapped[str] = col(String(120))
    customer_mobile: Mapped[str | None] = col(String(24))
    workshop_job_id: Mapped[str | None] = col(ForeignKey("workshop_jobs.id"), unique=True)
    vehicle: Mapped[dict | None] = col(JSON)
    payment_method: Mapped[str] = col(String(12))
    subtotal: Mapped[Decimal] = col(Numeric(14, 2))
    discount: Mapped[Decimal] = col(Numeric(14, 2))
    total: Mapped[Decimal] = col(Numeric(14, 2))
    sold_on: Mapped[date]
    created_by: Mapped[str] = col(String(36))
    created_at: Mapped[datetime] = col(default=now)
    refunded_at: Mapped[datetime | None]


class SaleLine(Base):
    __tablename__ = "sale_lines"

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    sale_id: Mapped[str] = col(ForeignKey("sales.id"), index=True)
    batch_id: Mapped[str | None] = col(ForeignKey("inventory_batches.id"))
    product_id: Mapped[str] = col(ForeignKey("products.id"))
    product_name: Mapped[str] = col(String(160))
    category: Mapped[str] = col(String(24))
    stock_unit: Mapped[str] = col(String(8), default="unit", server_default="unit")
    quantity: Mapped[int]
    unit_price: Mapped[Decimal] = col(Numeric(14, 2))
    unit_cost: Mapped[Decimal] = col(Numeric(14, 2))


class PendingPurchase(Base):
    __tablename__ = "pending_purchases"
    __table_args__ = (UniqueConstraint("supplier_id", "financial_year", "invoice_number"),)

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    branch_id: Mapped[str] = col(ForeignKey("branches.id"), index=True)
    supplier_id: Mapped[str] = col(ForeignKey("suppliers.id"))
    financial_year: Mapped[int]
    invoice_number: Mapped[str] = col(String(64))
    payload: Mapped[dict] = col(JSON)
