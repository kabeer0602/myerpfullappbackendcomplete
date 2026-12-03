"""Add subscription plans, business subscription state, and Razorpay payment orders."""

from datetime import UTC, datetime

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import mysql

revision = "platform_0003"
down_revision = "platform_0002"
branch_labels = None
depends_on = None

DEFAULT_PLANS = (
    (
        "free",
        "Free Starter",
        "मुफ़्त प्लान",
        "1 free shop workspace enabled by administrator",
        "FREE",
        0,
        30,
        True,
        True,
        1,
    ),
    (
        "monthly",
        "Monthly Plan",
        "मासिक प्लान",
        "Full business ERP & billing · ₹200 / month via UPI or Card",
        "MONTHLY",
        20000,
        30,
        False,
        True,
        2,
    ),
    (
        "yearly",
        "Yearly Plan",
        "वार्षिक प्लान",
        "Full annual ERP access · ₹2,000 / year via UPI or Card",
        "YEARLY",
        200000,
        365,
        False,
        True,
        3,
    ),
)


def upgrade():
    op.add_column("businesses", sa.Column("plan_code", sa.String(length=32), nullable=True))
    op.add_column(
        "businesses",
        sa.Column("subscription_status", sa.String(length=16), server_default="NONE", nullable=False),
    )
    op.add_column(
        "businesses",
        sa.Column(
            "subscription_expires_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            nullable=True,
        ),
    )

    op.create_table(
        "subscription_plans",
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("name_hi", sa.String(length=120), nullable=False),
        sa.Column("description", sa.String(length=255), nullable=False),
        sa.Column("interval", sa.String(length=16), nullable=False),
        sa.Column("amount_paise", sa.Integer(), nullable=False),
        sa.Column("duration_days", sa.Integer(), nullable=False),
        sa.Column("is_free", sa.Boolean(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("code", name=op.f("pk_subscription_plans")),
    )

    op.create_table(
        "payment_orders",
        sa.Column("id", sa.String(length=36), nullable=False),
        sa.Column("business_id", sa.String(length=36), nullable=True),
        sa.Column("user_id", sa.String(length=36), nullable=True),
        sa.Column("plan_code", sa.String(length=32), nullable=True),
        sa.Column("razorpay_order_id", sa.String(length=64), nullable=False),
        sa.Column("razorpay_payment_id", sa.String(length=64), nullable=True),
        sa.Column("razorpay_signature", sa.String(length=128), nullable=True),
        sa.Column("payment_method", sa.String(length=24), nullable=True),
        sa.Column("amount_paise", sa.Integer(), nullable=False),
        sa.Column("currency", sa.String(length=8), nullable=False),
        sa.Column("receipt", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("failure_reason", sa.String(length=255), nullable=True),
        sa.Column(
            "verified_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["business_id"], ["businesses.id"], name=op.f("fk_payment_orders_business_id_businesses")),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_payment_orders_user_id_users")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payment_orders")),
        sa.UniqueConstraint("razorpay_order_id", name=op.f("uq_payment_orders_razorpay_order_id")),
        sa.UniqueConstraint("razorpay_payment_id", name=op.f("uq_payment_orders_razorpay_payment_id")),
    )
    op.create_index("ix_payment_orders_business_status", "payment_orders", ["business_id", "status"], unique=False)
    op.create_index(op.f("ix_payment_orders_business_id"), "payment_orders", ["business_id"], unique=False)
    op.create_index(op.f("ix_payment_orders_user_id"), "payment_orders", ["user_id"], unique=False)
    op.create_index(op.f("ix_payment_orders_status"), "payment_orders", ["status"], unique=False)

    now_val = datetime.now(UTC).replace(tzinfo=None)
    plans_table = sa.table(
        "subscription_plans",
        sa.column("code"),
        sa.column("name"),
        sa.column("name_hi"),
        sa.column("description"),
        sa.column("interval"),
        sa.column("amount_paise", sa.Integer),
        sa.column("duration_days", sa.Integer),
        sa.column("is_free", sa.Boolean),
        sa.column("active", sa.Boolean),
        sa.column("sort_order", sa.Integer),
        sa.column("updated_at"),
    )
    op.bulk_insert(
        plans_table,
        [
            {
                "code": code,
                "name": name,
                "name_hi": name_hi,
                "description": description,
                "interval": interval,
                "amount_paise": amount_paise,
                "duration_days": duration_days,
                "is_free": is_free,
                "active": active,
                "sort_order": sort_order,
                "updated_at": now_val,
            }
            for code, name, name_hi, description, interval, amount_paise, duration_days, is_free, active, sort_order in DEFAULT_PLANS
        ],
    )


def downgrade():
    op.drop_index(op.f("ix_payment_orders_status"), table_name="payment_orders")
    op.drop_index(op.f("ix_payment_orders_user_id"), table_name="payment_orders")
    op.drop_index(op.f("ix_payment_orders_business_id"), table_name="payment_orders")
    op.drop_index("ix_payment_orders_business_status", table_name="payment_orders")
    op.drop_table("payment_orders")
    op.drop_table("subscription_plans")
    op.drop_column("businesses", "subscription_expires_at")
    op.drop_column("businesses", "subscription_status")
    op.drop_column("businesses", "plan_code")
