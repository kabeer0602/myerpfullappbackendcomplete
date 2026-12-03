"""Track reservations, sale measurement units and customer mobile numbers."""

import sqlalchemy as sa
from alembic import op

revision = "tenant_0003"
down_revision = "tenant_0002"


def upgrade():
    op.add_column("inventory_batches", sa.Column("reserved_base_units", sa.Integer, nullable=False, server_default="0"))
    with op.batch_alter_table("inventory_batches") as batches:
        batches.create_check_constraint("valid_reserved_stock",
                                        "reserved_base_units >= 0 AND reserved_base_units <= base_units")
    op.add_column("sales", sa.Column("customer_mobile", sa.String(24), nullable=True))
    op.add_column("sale_lines", sa.Column("stock_unit", sa.String(8), nullable=False, server_default="unit"))


def downgrade():
    op.drop_column("sale_lines", "stock_unit")
    op.drop_column("sales", "customer_mobile")
    with op.batch_alter_table("inventory_batches") as batches:
        batches.drop_constraint("valid_reserved_stock", type_="check")
        batches.drop_column("reserved_base_units")
