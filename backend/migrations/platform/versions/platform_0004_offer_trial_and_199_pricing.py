"""Add Rs 1 1-month trial offer and update monthly (Rs 199) / yearly (Rs 199 x 12) plans."""

from datetime import UTC, datetime

from alembic import op
import sqlalchemy as sa

revision = "platform_0004"
down_revision = "platform_0003"
branch_labels = None
depends_on = None


def _plans_table():
    return sa.table(
        "subscription_plans",
        sa.column("code", sa.String),
        sa.column("name", sa.String),
        sa.column("name_hi", sa.String),
        sa.column("description", sa.String),
        sa.column("interval", sa.String),
        sa.column("amount_paise", sa.Integer),
        sa.column("duration_days", sa.Integer),
        sa.column("is_free", sa.Boolean),
        sa.column("active", sa.Boolean),
        sa.column("sort_order", sa.Integer),
        sa.column("updated_at", sa.DateTime),
    )


def upgrade():
    conn = op.get_bind()
    plans = _plans_table()
    now_val = datetime.now(UTC).replace(tzinfo=None)

    existing = conn.execute(sa.select(plans.c.code).where(plans.c.code == "trial")).first()
    if existing is None:
        op.bulk_insert(
            plans,
            [
                {
                    "code": "trial",
                    "name": "1 Month Free Trial Offer",
                    "name_hi": "1 माह ट्रायल ऑफर",
                    "description": "Limited-time launch offer · 1 month full ERP access for ₹1 via UPI or Card",
                    "interval": "TRIAL",
                    "amount_paise": 100,
                    "duration_days": 30,
                    "is_free": False,
                    "active": True,
                    "sort_order": 1,
                    "updated_at": now_val,
                }
            ],
        )

    op.execute(
        plans.update()
        .where(plans.c.code == "monthly")
        .values(
            description="Full business ERP & billing · ₹199 / month via UPI or Card",
            amount_paise=19900,
            sort_order=2,
            updated_at=now_val,
        )
    )
    op.execute(
        plans.update()
        .where(plans.c.code == "yearly")
        .values(
            description="Full annual ERP access · ₹2,388 / year (₹199 × 12) via UPI or Card",
            amount_paise=238800,
            sort_order=3,
            updated_at=now_val,
        )
    )
    op.execute(
        plans.update()
        .where(plans.c.code == "free")
        .values(
            active=False,
            sort_order=4,
            updated_at=now_val,
        )
    )


def downgrade():
    plans = _plans_table()
    now_val = datetime.now(UTC).replace(tzinfo=None)

    op.execute(plans.delete().where(plans.c.code == "trial"))
    op.execute(
        plans.update()
        .where(plans.c.code == "free")
        .values(active=True, sort_order=1, updated_at=now_val)
    )
    op.execute(
        plans.update()
        .where(plans.c.code == "monthly")
        .values(
            description="Full business ERP & billing · ₹200 / month via UPI or Card",
            amount_paise=20000,
            sort_order=2,
            updated_at=now_val,
        )
    )
    op.execute(
        plans.update()
        .where(plans.c.code == "yearly")
        .values(
            description="Full annual ERP access · ₹2,000 / year via UPI or Card",
            amount_paise=200000,
            sort_order=3,
            updated_at=now_val,
        )
    )
