"""Add point-of-sale records and pending supplier invoices."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

revision = "tenant_0002"
down_revision = "tenant_0001"


def upgrade():
    timestamp = sa.DateTime().with_variant(mysql.DATETIME(fsp=6), "mysql")
    op.create_table(
        "sales",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("branch_id", sa.String(36), sa.ForeignKey("branches.id"), nullable=False),
        sa.Column("financial_year", sa.Integer(), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("invoice_number", sa.String(40), nullable=False),
        sa.Column("customer", sa.String(120), nullable=False),
        sa.Column("payment_method", sa.String(12), nullable=False),
        sa.Column("subtotal", sa.Numeric(14, 2), nullable=False),
        sa.Column("discount", sa.Numeric(14, 2), nullable=False),
        sa.Column("total", sa.Numeric(14, 2), nullable=False),
        sa.Column("sold_on", sa.Date(), nullable=False),
        sa.Column("created_by", sa.String(36), nullable=False),
        sa.Column("created_at", timestamp, nullable=False),
        sa.Column("refunded_at", timestamp, nullable=True),
        sa.UniqueConstraint("branch_id", "financial_year", "number"),
    )
    op.create_index("ix_sales_branch_day", "sales", ["branch_id", "sold_on", "created_at"])
    op.create_table(
        "sale_lines",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("sale_id", sa.String(36), sa.ForeignKey("sales.id"), nullable=False),
        sa.Column("batch_id", sa.String(36), sa.ForeignKey("inventory_batches.id"), nullable=False),
        sa.Column("product_id", sa.String(36), sa.ForeignKey("products.id"), nullable=False),
        sa.Column("product_name", sa.String(160), nullable=False),
        sa.Column("category", sa.String(24), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_price", sa.Numeric(14, 2), nullable=False),
        sa.Column("unit_cost", sa.Numeric(14, 2), nullable=False),
    )
    op.create_index("ix_sale_lines_sale_id", "sale_lines", ["sale_id"])
    op.create_table(
        "pending_purchases",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("branch_id", sa.String(36), sa.ForeignKey("branches.id"), nullable=False),
        sa.Column("supplier_id", sa.String(36), sa.ForeignKey("suppliers.id"), nullable=False),
        sa.Column("financial_year", sa.Integer(), nullable=False),
        sa.Column("invoice_number", sa.String(64), nullable=False),
        sa.Column("payload", sa.JSON(), nullable=False),
        sa.UniqueConstraint("supplier_id", "financial_year", "invoice_number"),
    )
    op.create_index("ix_pending_purchases_branch_id", "pending_purchases", ["branch_id"])
    permissions = sa.table("permissions", sa.column("code", sa.String))
    assignments = sa.table("role_permissions", sa.column("role_code", sa.String), sa.column("permission_code", sa.String))
    roles = sa.table("roles", sa.column("code", sa.String))
    for code, allowed in {
        "sales.create": ["owner", "branch_manager", "pharmacist", "cashier"],
        "sales.view": ["owner", "branch_manager", "pharmacist", "cashier", "accountant"],
        "sales.refund": ["owner", "branch_manager"],
        "sales.reports": ["owner", "branch_manager", "accountant"],
    }.items():
        bind = op.get_bind()
        bind.execute(permissions.insert().values(code=code))
        bind.execute(assignments.insert().from_select(
            ["role_code", "permission_code"], sa.select(roles.c.code, sa.literal(code)).where(roles.c.code.in_(allowed))
        ))


def downgrade():
    for table, column in (("role_permissions", "permission_code"), ("permissions", "code")):
        mapping = sa.table(table, sa.column(column, sa.String))
        op.execute(mapping.delete().where(mapping.c[column].in_(
            ["sales.create", "sales.view", "sales.refund", "sales.reports"]
        )))
    op.drop_table("pending_purchases")
    op.drop_table("sale_lines")
    op.drop_table("sales")
