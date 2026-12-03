import hashlib
from datetime import timedelta
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy import case, func, or_, select
from sqlalchemy.exc import IntegrityError

from app.database.tenant import IdempotencyRecord, InventoryBatch, InventoryMovement, Product, ProductUnit, StockRule
from app.dependencies import Actor, current_actor, tenant
from app.modules.businesses.categories import GOODS_CATEGORIES, workspace_profile
from app.modules.businesses.service import authorized_branch
from app.modules.inventory.measurements import FRACTIONAL_UNITS, freshness_days
from app.modules.inventory.schemas import UNDATED_STOCK, Adjustment, BatchInput, ReservationInput, RuleInput, UnitInput, today_india
from app.modules.workshop.schemas import is_service

router = APIRouter(prefix="/businesses/{business_id}", tags=["Inventory"])
MAX_STOCK = 999_999_999


def view(batch, name=None):
    return {"id": batch.id, "branch_id": batch.branch_id, "product_id": batch.product_id, "name": name,
            "batch_number": batch.batch_number, "expiry_date": None if batch.expiry_date == UNDATED_STOCK else batch.expiry_date,
            "manufacture_date": batch.manufacture_date, "base_units": batch.base_units, "reserved_base_units": batch.reserved_base_units,
            "purchase_price": str(batch.purchase_price), "mrp": str(batch.mrp),
            "retail_price": str(batch.retail_price) if batch.retail_price is not None else None,
            "wholesale_price": str(batch.wholesale_price) if batch.wholesale_price is not None else None}


async def receipt(db, actor_id, operation, key, hash_value, lock=False):
    statement = select(IdempotencyRecord).where(
        IdempotencyRecord.actor_id == actor_id, IdempotencyRecord.operation == operation,
        IdempotencyRecord.request_key == key,
    )
    result = await db.scalar(statement.with_for_update() if lock else statement)
    if result and result.payload_hash != hash_value:
        raise HTTPException(409, "Idempotency key already used with different details")
    return result


@router.get("/batches")
async def list_batches(
    branch_id: UUID, product_id: UUID | None = None, filter: Literal["all", "expired", "expiring", "available"] = "all",
    days: int = Query(90, ge=1, le=365), limit: int = Query(80, ge=1, le=100), offset: int = Query(0, ge=0),
    actor: Actor = Depends(current_actor), context=Depends(tenant),
):
    db, member, _ = context
    await authorized_branch(db, member, actor.id, str(branch_id), "inventory.view")
    query = select(InventoryBatch, Product.name).join(Product, InventoryBatch.product_id == Product.id).where(
        InventoryBatch.branch_id == str(branch_id)
    )
    if product_id:
        query = query.where(InventoryBatch.product_id == str(product_id))
    today = today_india()
    if filter != "all":
        query = query.where(InventoryBatch.base_units > 0)
    if filter == "expired":
        query = query.where(InventoryBatch.expiry_date < today)
    if filter in ("expiring", "available"):
        query = query.where(InventoryBatch.expiry_date >= today)
    if filter == "expiring":
        query = query.where(InventoryBatch.expiry_date <= today + timedelta(days=days))
    rows = await db.execute(query.order_by(InventoryBatch.expiry_date, InventoryBatch.id).offset(offset).limit(limit))
    return [view(batch, name) for batch, name in rows]


@router.post("/batches", status_code=201)
async def add_batch(
    data: BatchInput, idempotency_key: UUID = Header(alias="Idempotency-Key"),
    actor: Actor = Depends(current_actor), context=Depends(tenant),
):
    db, member, business = context
    branch_id, product_id, key = str(data.branch_id), str(data.product_id), str(idempotency_key)
    await authorized_branch(db, member, actor.id, branch_id, "inventory.manage")
    expiry = data.expiry_date or UNDATED_STOCK
    if expiry == UNDATED_STOCK and workspace_profile(business.category_code).expiry_required:
        raise HTTPException(422, "Enter an expiry date for this business category")
    product = await db.get(Product, product_id)
    if not product:
        raise HTTPException(404, "Product not found")
    if is_service(product):
        raise HTTPException(422, "Services do not use stock batches")
    operation = "inventory.create_batch"
    hash_value = hashlib.sha256(data.model_dump_json().encode()).hexdigest()
    existing = await receipt(db, actor.id, operation, key, hash_value)
    if existing:
        return view(await db.get(InventoryBatch, existing.result_id))
    batch = InventoryBatch(
        **data.model_dump(exclude={"branch_id", "product_id", "opening_base_units", "expiry_date"}),
        branch_id=branch_id, product_id=product_id, base_units=data.opening_base_units, expiry_date=expiry,
    )
    db.add(batch)
    try:
        await db.flush()
        if batch.base_units:
            db.add(InventoryMovement(branch_id=branch_id, batch_id=batch.id, kind="OPENING",
                                     delta=batch.base_units, balance=batch.base_units, created_by=actor.id))
        db.add(IdempotencyRecord(actor_id=actor.id, operation=operation, request_key=key,
                                 payload_hash=hash_value, result_id=batch.id))
        await db.commit()
    except IntegrityError:
        await db.rollback()
        existing = await receipt(db, actor.id, operation, key, hash_value)
        if existing:
            return view(await db.get(InventoryBatch, existing.result_id))
        raise HTTPException(409, "This batch already exists for the product and branch") from None
    return view(batch)


@router.post("/batches/{batch_id}/adjustments")
async def adjust(
    batch_id: UUID, data: Adjustment, idempotency_key: UUID = Header(alias="Idempotency-Key"),
    actor: Actor = Depends(current_actor), context=Depends(tenant),
):
    db, member, _ = context
    branch_id = str(data.branch_id)
    await authorized_branch(db, member, actor.id, branch_id, "inventory.manage")
    key = str(idempotency_key)
    hash_value = hashlib.sha256((str(batch_id) + data.model_dump_json()).encode()).hexdigest()
    operation = "inventory.adjust"
    batch = await db.scalar(select(InventoryBatch).where(
        InventoryBatch.id == str(batch_id), InventoryBatch.branch_id == branch_id,
    ).with_for_update())
    if not batch:
        raise HTTPException(404, "Batch not found")
    previous = await receipt(db, actor.id, operation, key, hash_value, lock=True)
    if previous:
        return movement_view(await db.get(InventoryMovement, previous.result_id, with_for_update=True))
    multiplier = 1
    if data.unit:
        unit = await db.get(ProductUnit, (batch.product_id, data.unit.strip().casefold()))
        if not unit:
            raise HTTPException(422, "Unit is not configured for this product")
        multiplier = unit.base_units
    delta = data.quantity_delta * multiplier
    balance = batch.base_units + delta
    if not 0 <= balance <= MAX_STOCK:
        raise HTTPException(409, "Adjustment would put stock outside the allowed range")
    if balance < batch.reserved_base_units:
        raise HTTPException(409, "Release the batch reservation before removing reserved stock")
    if data.operation == "EXPIRED" and batch.expiry_date >= today_india():
        raise HTTPException(422, "This batch has not reached its expiry date")
    batch.base_units = balance
    movement = InventoryMovement(branch_id=branch_id, batch_id=batch.id, kind=data.operation,
                                 delta=delta, balance=balance, reason=data.reason, created_by=actor.id)
    db.add(movement)
    try:
        await db.flush()
        db.add(IdempotencyRecord(actor_id=actor.id, operation=operation, request_key=key,
                                 payload_hash=hash_value, result_id=movement.id))
        await db.commit()
    except IntegrityError:
        await db.rollback()
        previous = await receipt(db, actor.id, operation, key, hash_value)
        if previous:
            return movement_view(await db.get(InventoryMovement, previous.result_id))
        raise HTTPException(409, "Adjustment conflicts with a concurrent operation") from None
    return movement_view(movement)


@router.put("/products/{product_id}/units")
async def configure_unit(
    product_id: UUID, branch_id: UUID, data: UnitInput,
    actor: Actor = Depends(current_actor), context=Depends(tenant),
):
    db, member, _ = context
    await authorized_branch(db, member, actor.id, str(branch_id), "inventory.manage")
    if not await db.get(Product, str(product_id)):
        raise HTTPException(404, "Product not found")
    label = data.label.strip().casefold()
    if not label:
        raise HTTPException(422, "Enter the unit label")
    await db.merge(ProductUnit(product_id=str(product_id), label=label, base_units=data.base_units))
    await db.commit()
    return {"label": label, "base_units": data.base_units}


@router.put("/batches/{batch_id}/reservation")
async def set_reservation(batch_id: UUID, data: ReservationInput, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, member, business = context
    branch_id = str(data.branch_id)
    await authorized_branch(db, member, actor.id, branch_id, "inventory.manage")
    if business.category_code not in GOODS_CATEGORIES:
        raise HTTPException(404, "Batch reservations are unavailable for this business")
    batch = await db.scalar(select(InventoryBatch).where(
        InventoryBatch.id == str(batch_id), InventoryBatch.branch_id == branch_id,
    ).with_for_update())
    if not batch:
        raise HTTPException(404, "Batch not found")
    if data.reserved_base_units > batch.base_units or (data.reserved_base_units and batch.expiry_date < today_india()):
        raise HTTPException(409, "Reserve only stock that is available and within its freshness date")
    batch.reserved_base_units = data.reserved_base_units
    await db.commit()
    return view(batch)


def movement_view(row):
    return {"id": row.id, "batch_id": row.batch_id, "kind": row.kind, "delta": row.delta,
            "balance": row.balance, "reason": row.reason, "created_at": row.created_at.isoformat() + "Z"}


@router.get("/batches/{batch_id}/movements")
async def movements(
    batch_id: UUID, branch_id: UUID, limit: int = Query(80, ge=1, le=100),
    actor: Actor = Depends(current_actor), context=Depends(tenant),
):
    db, member, _ = context
    await authorized_branch(db, member, actor.id, str(branch_id), "inventory.view")
    batch = await db.get(InventoryBatch, str(batch_id))
    if not batch or batch.branch_id != str(branch_id):
        raise HTTPException(404, "Batch not found")
    rows = await db.scalars(select(InventoryMovement).where(InventoryMovement.batch_id == str(batch_id))
                           .order_by(InventoryMovement.created_at.desc(), InventoryMovement.id).limit(limit))
    return [movement_view(row) for row in rows]


@router.put("/inventory/reorder-points")
async def set_reorder_point(data: RuleInput, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, member, _ = context
    branch_id, product_id = str(data.branch_id), str(data.product_id)
    await authorized_branch(db, member, actor.id, branch_id, "inventory.manage")
    if not await db.get(Product, product_id):
        raise HTTPException(404, "Product not found")
    await db.merge(StockRule(branch_id=branch_id, product_id=product_id, reorder_point=data.reorder_point))
    await db.commit()
    return data


@router.get("/inventory/stock-alerts")
async def stock_alerts(
    branch_id: UUID, limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0),
    actor: Actor = Depends(current_actor), context=Depends(tenant),
):
    db, member, _ = context
    await authorized_branch(db, member, actor.id, str(branch_id), "inventory.view")
    stock = (
        select(InventoryBatch.product_id.label("id"),
               func.sum(InventoryBatch.base_units - InventoryBatch.reserved_base_units).label("available"))
        .where(InventoryBatch.branch_id == str(branch_id), InventoryBatch.expiry_date >= today_india())
        .group_by(InventoryBatch.product_id).subquery()
    )
    balance = func.coalesce(stock.c.available, 0)
    rows = await db.execute(
        select(Product.id, Product.name, StockRule.reorder_point, balance.label("available"))
        .select_from(StockRule).join(Product, Product.id == StockRule.product_id)
        .outerjoin(stock, stock.c.id == Product.id)
        .where(StockRule.branch_id == str(branch_id), balance <= StockRule.reorder_point)
        .order_by(balance, Product.name, Product.id).offset(offset).limit(limit)
    )
    return [{"product_id": row.id, "name": row.name, "reorder_point": row.reorder_point,
             "available": int(row.available), "status": "OUT_OF_STOCK" if row.available == 0 else "LOW_STOCK"}
            for row in rows]


@router.get("/inventory/summary")
async def stock_summary(branch_id: UUID, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, member, business = context
    await authorized_branch(db, member, actor.id, str(branch_id), "inventory.view")
    today = today_india()
    available = InventoryBatch.expiry_date >= today
    near_expiry = InventoryBatch.expiry_date.between(today, today + timedelta(days=freshness_days(business.category_code)))
    sellable = InventoryBatch.base_units - InventoryBatch.reserved_base_units
    stock = await db.execute(select(
        func.count(func.distinct(case((available & (sellable > 0), InventoryBatch.product_id)))),
        func.sum(case((available, sellable), else_=0)),
        func.count(case((near_expiry, 1))),
        func.count(case((InventoryBatch.expiry_date < today, 1))),
        func.count(func.distinct(case((near_expiry, InventoryBatch.product_id)))),
    ).where(InventoryBatch.branch_id == str(branch_id), InventoryBatch.base_units > 0))
    in_stock, units, expiring, expired, expiring_products = stock.one()
    balances = select(InventoryBatch.product_id, func.sum(sellable).label("units"),
                      func.max(case((near_expiry & (InventoryBatch.base_units > 0), 1), else_=0)).label("freshness")).where(
        InventoryBatch.branch_id == str(branch_id), available,
    ).group_by(InventoryBatch.product_id).subquery()
    low = await db.scalar(select(func.count()).select_from(StockRule).outerjoin(
        balances, balances.c.product_id == StockRule.product_id,
    ).where(StockRule.branch_id == str(branch_id), func.coalesce(balances.c.units, 0) <= StockRule.reorder_point))
    low_in_stock = await db.scalar(select(func.count()).select_from(StockRule).join(
        balances, balances.c.product_id == StockRule.product_id,
    ).where(StockRule.branch_id == str(branch_id), balances.c.units > 0, balances.c.units <= StockRule.reorder_point))
    product_scope = (Product.identity["garage_category"].as_string().is_distinct_from("services")
                     if business.category_code == "garage" else True)
    products = await db.scalar(select(func.count()).select_from(Product).where(product_scope))
    result = {"products": products, "in_stock": in_stock, "units": int(units or 0), "low": low,
              "low_in_stock": low_in_stock, "expiring": expiring, "expired": expired, "expiring_products": expiring_products}
    if business.category_code in GOODS_CATEGORIES:
        critical = Product.identity["critical_stock"].as_boolean().is_(True)
        balance = func.coalesce(balances.c.units, 0)
        urgent = or_(balance == 0, balance <= StockRule.reorder_point, balances.c.freshness == 1, critical)
        critical_count, urgent_count = (await db.execute(select(
            func.count(case((critical, 1))), func.count(case((urgent, 1))),
        ).select_from(Product).outerjoin(balances, balances.c.product_id == Product.id).outerjoin(
            StockRule, (StockRule.product_id == Product.id) & (StockRule.branch_id == str(branch_id)),
        ).where(product_scope))).one()
        basis = case((Product.identity["stock_unit"].as_string().in_(FRACTIONAL_UNITS), 1000), else_=1)
        value = await db.scalar(select(func.sum(InventoryBatch.base_units *
            func.coalesce(InventoryBatch.retail_price, InventoryBatch.mrp) / basis)).join(
                Product, Product.id == InventoryBatch.product_id,
            ).where(InventoryBatch.branch_id == str(branch_id), available))
        result.update(out=products - in_stock, critical=critical_count, urgent=urgent_count, value=str(value or 0))
    return result


@router.get("/inventory/products/{product_id}/movements")
async def product_movements(product_id: UUID, branch_id: UUID, limit: int = Query(10, ge=1, le=100),
                            actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, member, _ = context
    await authorized_branch(db, member, actor.id, str(branch_id), "inventory.view")
    rows = await db.execute(select(InventoryMovement, InventoryBatch.batch_number)
                            .join(InventoryBatch, InventoryBatch.id == InventoryMovement.batch_id)
                            .where(InventoryMovement.branch_id == str(branch_id), InventoryBatch.product_id == str(product_id))
                            .order_by(InventoryMovement.created_at.desc(), InventoryMovement.id.desc()).limit(limit))
    return [{**movement_view(row), "batch_number": number} for row, number in rows]
