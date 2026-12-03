"""Add workshop jobs, vehicle details and service bill lines."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision = "tenant_0004"
down_revision = "tenant_0003"


def upgrade():
    timestamp = sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql")
    op.create_table(
        "workshop_jobs",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("branch_id", sa.String(36), sa.ForeignKey("branches.id"), nullable=False),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("customer", sa.String(120), nullable=False),
        sa.Column("customer_mobile", sa.String(24), nullable=True),
        sa.Column("vehicle_type", sa.String(8), nullable=False),
        sa.Column("vehicle_number", sa.String(24), nullable=False),
        sa.Column("vehicle_model", sa.String(100), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("scheduled_on", sa.Date(), nullable=False),
        sa.Column("next_service_on", sa.Date(), nullable=True),
        sa.Column("notes", sa.String(500), nullable=False),
        sa.Column("created_by", sa.String(36), nullable=False),
        sa.Column("created_at", timestamp, nullable=False),
        sa.Column("updated_at", timestamp, nullable=False),
    )
    op.create_index("ix_workshop_branch_status", "workshop_jobs", ["branch_id", "status", "scheduled_on"])
    with op.batch_alter_table("sales") as sales:
        sales.add_column(sa.Column("workshop_job_id", sa.String(36), nullable=True))
        sales.add_column(sa.Column("vehicle", sa.JSON(), nullable=True))
        sales.create_unique_constraint("uq_sales_workshop_job_id", ["workshop_job_id"])
        sales.create_foreign_key("fk_sales_workshop_job_id_workshop_jobs", "workshop_jobs", ["workshop_job_id"], ["id"])
    with op.batch_alter_table("sale_lines") as lines:
        lines.alter_column("batch_id", existing_type=sa.String(36), nullable=True)
    op.add_column("purchase_invoices", sa.Column("notes", sa.String(500), nullable=False, server_default=""))


def downgrade():
    connection = op.get_bind()
    lines = sa.table("sale_lines", sa.column("batch_id", sa.String))
    if connection.scalar(sa.select(sa.literal(1)).select_from(lines).where(lines.c.batch_id.is_(None)).limit(1)):
        raise RuntimeError("Export workshop service sales before downgrading this tenant schema")
    op.drop_column("purchase_invoices", "notes")
    with op.batch_alter_table("sale_lines") as lines:
        lines.alter_column("batch_id", existing_type=sa.String(36), nullable=False)
    with op.batch_alter_table("sales") as sales:
        sales.drop_constraint("fk_sales_workshop_job_id_workshop_jobs", type_="foreignkey")
        sales.drop_constraint("uq_sales_workshop_job_id", type_="unique")
        sales.drop_column("workshop_job_id")
        sales.drop_column("vehicle")
    op.drop_table("workshop_jobs")
