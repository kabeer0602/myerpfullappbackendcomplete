from decimal import ROUND_HALF_UP, Decimal

from fastapi import HTTPException
from sqlalchemy import select

from app.database.tenant import InventoryBatch, InventoryMovement, Product, ProductUnit, PurchaseLine
from app.modules.inventory.measurements import stock_unit
from app.modules.inventory.schemas import UNDATED_STOCK

MONEY = Decimal("0.01")
MAX_STOCK = 999_999_999


def line_amount(value):
    return value.subtotal() - value.discount_amount


async def post_item(db, invoice, item, actor, product: Product, unit: ProductUnit | None):
    multiplier = unit.base_units if unit else 1
    intake = (item.quantity + item.free_quantity) * multiplier
    batch_number = item.batch_number.strip()
    expiry = item.expiry_date or UNDATED_STOCK
    batch = await db.scalar(select(InventoryBatch).where(
        InventoryBatch.product_id == product.id, InventoryBatch.branch_id == invoice.branch_id,
        InventoryBatch.batch_number == batch_number, InventoryBatch.expiry_date == expiry,
    ).with_for_update())
    if not batch:
        batch = InventoryBatch(product_id=product.id, branch_id=invoice.branch_id, batch_number=batch_number,
                               expiry_date=expiry, manufacture_date=item.manufacture_date, base_units=0,
                               mrp=item.mrp_per_base_unit,
                               purchase_price=(item.purchase_rate / multiplier).quantize(MONEY, rounding=ROUND_HALF_UP))
        db.add(batch)
        await db.flush()
    elif batch.manufacture_date and item.manufacture_date and batch.manufacture_date != item.manufacture_date:
        raise HTTPException(409, "Existing batch has a different manufacturing date")
    if batch.base_units + intake > MAX_STOCK:
        raise HTTPException(409, "Purchase would exceed the allowed stock quantity")
    batch.base_units += intake
    db.add(InventoryMovement(branch_id=invoice.branch_id, batch_id=batch.id, kind="PURCHASE",
                             delta=intake, balance=batch.base_units, reason=f"Purchase {invoice.id}", created_by=actor.id))
    db.add(PurchaseLine(
        invoice_id=invoice.id, branch_id=invoice.branch_id, product_id=product.id,
        product_name=product.name, batch_id=batch.id,
        batch_number=batch_number, expiry_date=expiry, manufacture_date=item.manufacture_date,
        quantity=item.quantity, free_quantity=item.free_quantity, unit_label=stock_unit(product) if item.weighed else unit.label if unit else None,
        multiplier=multiplier, purchase_rate=item.purchase_rate, mrp_per_base_unit=item.mrp_per_base_unit,
        discount_amount=item.discount_amount, tax_amount=item.tax_amount, base_units=intake,
    ))
