import hashlib
import json
from datetime import timedelta
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from pydantic import ValidationError
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import aliased
from sqlalchemy.exc import IntegrityError

from app.database.catalogue import CatalogueVersion, Medicine
from app.database.tenant import IdempotencyRecord, InventoryBatch, OutboxEvent, Product, ProductUnit, SaleLine, StockRule
from app.dependencies import Actor, catalogue, current_actor, tenant
from app.modules.businesses.categories import GOODS_CATEGORIES, workspace_profile
from app.modules.businesses.service import authorized_branch, can
from app.modules.inventory.schemas import UNDATED_STOCK, today_india
from app.modules.inventory.measurements import freshness_days, stock_unit
from app.modules.medicines.schemas import Identity, ProductEdit, ProductInput, ProductPhotoInput
from app.modules.medicines.service import medicine_view, normalized, product_view, search_statement, similar_names
from app.modules.workshop.schemas import VehicleType, is_service

router = APIRouter(tags=["Medicines"])


def scoped_identity(values, category):
    scoped = {"meat_category", "grocery_category", "garage_category", "stock_unit", "critical_stock", "vehicle_type", "service_rate"}
    if category in GOODS_CATEGORIES:
        scoped -= {f"{category}_category", "stock_unit", "critical_stock"}
    if category == "garage":
        scoped -= {"vehicle_type", "service_rate"}
    return {key: value for key, value in values.items() if key not in scoped}


@router.get("/medicines/search")
async def search_master(
    request: Request, q: str = Query(min_length=2, max_length=160), limit: int = Query(20, ge=1, le=50),
    actor: Actor = Depends(current_actor), db=Depends(catalogue),
):
    if len(normalized(q)) < 2:
        return []
    version = await db.get(CatalogueVersion, 1)
    query_key = hashlib.sha256(q.strip().casefold().encode()).hexdigest()
    key = f"erp:catalogue:v{version.version}:{limit}:{query_key}"
    redis = request.app.state.redis
    try:
        cached = await redis.get(key)
        if cached:
            return json.loads(cached)
    except Exception:
        pass
    statement = search_statement(q.strip(), limit, db.bind.dialect.name == "mysql")
    result = [medicine_view(row) async for row in await db.stream_scalars(statement)]
    if not result:
        result = [medicine_view(row) for row in await similar_names(db, q, limit)]
    try:
        await redis.set(key, json.dumps(result), ex=90)
    except Exception:
        pass
    return result


@router.get("/businesses/{business_id}/products")
async def search_products(
    branch_id: UUID, q: str = Query("", max_length=160), limit: int = Query(30, ge=1, le=50),
    stock_filter: Literal["all", "available", "low", "expiring", "out", "critical", "urgent"] = "all",
    item_type: Literal["medicine", "medical_supply"] | None = None,
    offset: int = Query(0, ge=0), medical: bool = False,
    product_id: UUID | None = None,
    category: Literal["pain-relief", "antibiotic", "allergy", "gastric", "chicken", "mutton", "fish", "eggs", "marinated",
                      "staples", "oils-ghee", "snacks", "dairy", "beverages", "household", "other",
                      "services", "engine", "brakes", "chain", "electrical", "filters", "tyres", "oils", "batteries", "accessories"] | None = None,
    vehicle_type: VehicleType | None = None, include_services: bool = False,
    actor: Actor = Depends(current_actor), context=Depends(tenant),
):
    db, member, business = context
    kind = business.category_code
    await authorized_branch(db, member, actor.id, str(branch_id), "products.view")
    query = select(Product).order_by(Product.search_name, Product.id).offset(offset).limit(limit)
    workshop_service = Product.identity["garage_category"].as_string() == "services"
    if kind == "garage":
        if not include_services and not product_id:
            query = query.where(Product.identity["garage_category"].as_string().is_distinct_from("services"))
        if vehicle_type:
            fit = Product.identity["vehicle_type"].as_string()
            query = query.where(or_(fit.is_(None), fit.in_(("both", vehicle_type))))
    if product_id:
        query = query.where(Product.id == str(product_id))
    if item_type == "medicine":
        query = query.where(or_(Product.identity["item_type"].as_string() == "medicine",
                                Product.identity["item_type"].as_string().is_(None)))
    if item_type == "medical_supply":
        query = query.where(Product.identity["item_type"].as_string() == "medical_supply")
    if category:
        value = Product.identity[f"{kind}_category" if kind in GOODS_CATEGORIES else "shop_category"].as_string()
        query = query.where(or_(value.is_(None), value == category, value == "null") if category == "other" else value == category)
    if q.strip():
        term = normalized(q)[:200]
        if not term:
            return []
        name_match = Product.search_name.contains(term, autoescape=True) if medical else Product.search_name.startswith(term)
        query = query.where(or_(Product.barcode == q.strip(), name_match))
    if not await can(db, actor.id, "inventory.view"):
        if stock_filter != "all":
            raise HTTPException(403, "Inventory access required")
        return [product_view(row) async for row in await db.stream_scalars(query)]
    today = today_india()
    stock = (select(InventoryBatch.product_id,
                    func.sum(InventoryBatch.base_units - InventoryBatch.reserved_base_units).label("units"),
                    func.sum(InventoryBatch.reserved_base_units).label("reserved"),
                    func.min(case((InventoryBatch.expiry_date != UNDATED_STOCK, InventoryBatch.expiry_date))).label("expiry"),
                    func.max(InventoryBatch.mrp).label("mrp"))
             .where(InventoryBatch.branch_id == str(branch_id), InventoryBatch.base_units > 0,
                    InventoryBatch.expiry_date >= today)
             .group_by(InventoryBatch.product_id).subquery())
    units = func.coalesce(stock.c.units, 0)
    query = (query.outerjoin(stock, stock.c.product_id == Product.id)
             .outerjoin(StockRule, (StockRule.product_id == Product.id) & (StockRule.branch_id == str(branch_id)))
             .add_columns(units, stock.c.expiry, stock.c.mrp, StockRule.reorder_point))
    low = (units > 0) & (units <= StockRule.reorder_point)
    expiring = stock.c.expiry <= today + timedelta(days=freshness_days(business.category_code))
    critical = Product.identity["critical_stock"].as_boolean().is_(True)
    filters = {"available": units > 0, "out": units == 0, "low": low, "expiring": expiring,
               "critical": critical, "urgent": or_(low, expiring, units == 0, critical)}
    if stock_filter != "all":
        stock_requirement = filters[stock_filter]
        if kind == "garage" and include_services and stock_filter == "available":
            stock_requirement = or_(stock_requirement, workshop_service)
        query = query.where(stock_requirement)
    if medical:
        first = aliased(InventoryBatch)
        batch_id = (select(first.id).where(first.branch_id == str(branch_id), first.product_id == Product.id)
                    .order_by(case((first.expiry_date >= today, 0), else_=1),
                              case((first.base_units > first.reserved_base_units, 0), else_=1), first.expiry_date, first.id)
                    .limit(1).correlate(Product).scalar_subquery())
        query = query.outerjoin(InventoryBatch, (InventoryBatch.product_id == Product.id) &
                                (InventoryBatch.id == batch_id)).add_columns(InventoryBatch, func.coalesce(stock.c.reserved, 0))
        results = (await db.execute(query)).all()
        pack_units = {}
        if results:
            available = func.sum(func.floor((InventoryBatch.base_units - InventoryBatch.reserved_base_units) / ProductUnit.base_units))
            unit_rows = await db.execute(select(ProductUnit.product_id, ProductUnit.label, ProductUnit.base_units, available)
                .outerjoin(InventoryBatch, (InventoryBatch.product_id == ProductUnit.product_id)
                           & (InventoryBatch.branch_id == str(branch_id)) & (InventoryBatch.expiry_date >= today))
                .where(ProductUnit.product_id.in_([product.id for product, *_ in results]))
                .group_by(ProductUnit.product_id, ProductUnit.label, ProductUnit.base_units)
                .order_by(ProductUnit.base_units, ProductUnit.label))
            for product_id_, label, multiplier, packs in unit_rows:
                pack_units.setdefault(product_id_, []).append({
                    "label": label, "base_units": multiplier, "available": int(packs or 0),
                })
        return [{**product_view(product), "stock": {"units": int(quantity), "next_expiry": expiry,
                 "max_batch_mrp": str(mrp) if mrp is not None else None, "reorder_point": reorder_point, "reserved": int(reserved)},
                 "units": pack_units.get(product.id, []),
                 "batch": {"id": batch.id, "number": batch.batch_number,
                           "expiry": None if batch.expiry_date == UNDATED_STOCK else batch.expiry_date,
                           "mrp": str(batch.mrp), "price": str(batch.mrp if batch.retail_price is None else batch.retail_price)}
                 if batch else None}
                for product, quantity, expiry, mrp, reorder_point, batch, reserved in results]
    return [{**product_view(product), "stock": {"units": int(quantity), "next_expiry": expiry,
            "max_batch_mrp": str(mrp) if mrp is not None else None, "reorder_point": reorder_point}}
            for product, quantity, expiry, mrp, reorder_point in await db.execute(query)]


async def previous_product(db, actor_id, key, digest):
    entry = await db.scalar(select(IdempotencyRecord).where(
        IdempotencyRecord.actor_id == actor_id, IdempotencyRecord.operation == "products.create",
        IdempotencyRecord.request_key == key,
    ))
    if entry and entry.payload_hash != digest:
        raise HTTPException(409, "Idempotency key already used for different product details")
    return await db.get(Product, entry.result_id) if entry else None


@router.put("/businesses/{business_id}/products/{product_id}/photo")
async def set_product_photo(
    product_id: UUID, data: ProductPhotoInput,
    actor: Actor = Depends(current_actor), context=Depends(tenant),
):
    db, member, _ = context
    await authorized_branch(db, member, actor.id, str(data.branch_id), "products.create")
    product = await db.get(Product, str(product_id), with_for_update=True)
    if not product:
        raise HTTPException(404, "Product not found")
    product.identity = {**product.identity, "image": data.image}
    await db.commit()
    return product_view(product)


@router.patch("/businesses/{business_id}/products/{product_id}")
async def edit_product(product_id: UUID, data: ProductEdit,
                       actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, member, business = context
    await authorized_branch(db, member, actor.id, str(data.branch_id), "products.create")
    product = await db.get(Product, str(product_id), with_for_update=True)
    if not product:
        raise HTTPException(404, "Product not found")
    updates = data.identity.model_dump(mode="json", exclude_unset=True)
    updates = scoped_identity(updates, business.category_code)
    switching_service = ("garage_category" in updates and
                         (updates["garage_category"] == "services") != is_service(product))
    if switching_service:
        if await db.scalar(select(SaleLine.id).where(SaleLine.product_id == product.id).limit(1)) or await db.scalar(
            select(InventoryBatch.id).where(InventoryBatch.product_id == product.id).limit(1)
        ):
            raise HTTPException(409, "A service or stocked part cannot change its type after it has history")
    if "stock_unit" in updates and updates["stock_unit"] != stock_unit(product):
        if await db.scalar(select(InventoryBatch.id).where(InventoryBatch.product_id == product.id).limit(1)):
            raise HTTPException(409, "The stock unit cannot be changed after batch history is recorded")
    existing = {key: value for key, value in product.identity.items() if key in Identity.model_fields}
    try:
        identity = Identity.model_validate({**existing, **updates})
    except ValidationError:
        raise HTTPException(422, "Some existing medicine details are invalid. Review the medicine before saving.") from None
    product.identity = {**product.identity, **identity.model_dump(mode="json")}
    product.name, product.search_name, product.barcode = identity.name, normalized(identity.name), identity.barcode
    await db.commit()
    return product_view(product)


@router.post("/businesses/{business_id}/products", status_code=201)
async def add_product(
    data: ProductInput, request: Request, idempotency_key: UUID = Header(alias="Idempotency-Key"),
    actor: Actor = Depends(current_actor), context=Depends(tenant),
):
    db, member, business = context
    await authorized_branch(db, member, actor.id, str(data.branch_id), "products.create")
    key = str(idempotency_key)
    digest = hashlib.sha256(data.model_dump_json().encode()).hexdigest()
    previous = await previous_product(db, actor.id, key, digest)
    if previous:
        return product_view(previous)
    master_id = str(data.master_medicine_id) if data.master_medicine_id else None
    medical = workspace_profile(business.category_code).medicine_catalogue
    if master_id and not medical:
        raise HTTPException(422, "The medicine catalogue is available to medical businesses")
    product = None
    if master_id:
        product = await db.scalar(select(Product).where(Product.master_medicine_id == master_id))
        if product is None:
            async with request.app.state.catalogue() as master_db:
                master = await master_db.get(Medicine, master_id)
                if not master:
                    raise HTTPException(404, "Verified master medicine not found")
                identity = master.identity
    else:
        identity = scoped_identity(data.identity.model_dump(mode="json"), business.category_code)
    create = product is None
    contribute = create and medical and not (data.private or master_id)
    if create:
        product = Product(
            name=identity["name"], search_name=normalized(identity["name"])[:200], barcode=identity.get("barcode"),
            master_medicine_id=master_id, identity=identity, private=data.private or not medical,
            contribution_status="PENDING" if contribute else None, created_by=actor.id,
        )
        db.add(product)
    try:
        await db.flush()
        if contribute:
            db.add(OutboxEvent(product_id=product.id, identity=identity))
        db.add(IdempotencyRecord(actor_id=actor.id, operation="products.create", request_key=key,
                                 payload_hash=digest, result_id=product.id))
        await db.commit()
    except IntegrityError:
        await db.rollback()
        previous = await previous_product(db, actor.id, key, digest)
        if previous:
            return product_view(previous)
        raise HTTPException(409, "Concurrent product change. Retry the request.") from None
    return product_view(product)
