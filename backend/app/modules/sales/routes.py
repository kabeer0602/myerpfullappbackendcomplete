from collections import defaultdict
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from hashlib import sha256
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from pydantic import Field, model_validator
from sqlalchemy import case, func, or_, select
from sqlalchemy.exc import IntegrityError

from app.database.base import now
from app.database.tenant import (
    AccountingEntry, Branch, BusinessSettings, IdempotencyRecord, InventoryBatch,
    InventoryMovement, InvoiceSequence, Product, ProductUnit, Sale, SaleLine,
)
from app.dependencies import Actor, current_actor, tenant
from app.modules.auth.schemas import Input
from app.modules.businesses.categories import GOODS_CATEGORIES, retail_settings_key, workspace_profile
from app.modules.businesses.service import authorized_branch
from app.modules.inventory.routes import MAX_STOCK, receipt
from app.modules.inventory.measurements import FRACTIONAL_UNITS, stock_amount, stock_unit
from app.modules.inventory.schemas import today_india
from app.modules.purchases.service import MONEY
from app.modules.workshop.routes import job_at_branch, job_vehicle
from app.modules.workshop.schemas import Vehicle, VehicleType, is_service

router = APIRouter(prefix="/businesses/{business_id}", tags=["Retail sales"])
Payment = Literal["CASH", "UPI", "CARD"]
ZERO = Decimal("0.00")
MAX_MONEY = Decimal("999999999999.99")


class CartItem(Input):
    product_id: UUID
    quantity: int = Field(gt=0, le=999_999)
    unit: str | None = Field(default=None, min_length=1, max_length=48)


class Cart(Input):
    branch_id: UUID
    items: list[CartItem] = Field(min_length=1, max_length=100)
    discount_percent: Decimal = Field(default=ZERO, ge=0, le=100, decimal_places=2, max_digits=5)
    vehicle_type: VehicleType | None = Field(default=None, exclude_if=lambda value: value is None)
    workshop_job_id: UUID | None = Field(default=None, exclude_if=lambda value: value is None)

    @model_validator(mode="after")
    def unique_products(self):
        if len({item.product_id for item in self.items}) != len(self.items):
            raise ValueError("Combine quantities for the same product")
        return self


class Checkout(Cart):
    customer: str = Field(default="", max_length=120)
    customer_mobile: str | None = Field(default=None, pattern=r"^\+?[0-9]{7,15}$", exclude_if=lambda value: value is None)
    payment_method: Payment
    quote_id: str = Field(pattern=r"^[a-f0-9]{64}$")
    vehicle: Vehicle | None = Field(default=None, exclude_if=lambda value: value is None)


async def sales_access(context, actor, branch_id, permission):
    db, member, business = context
    branch = await authorized_branch(db, member, actor.id, str(branch_id), permission)
    if business.category_code not in GOODS_CATEGORIES and not workspace_profile(business.category_code).medicine_catalogue:
        raise HTTPException(404, "Retail sales are unavailable for this business")
    return branch


def category_for(product, business_category):
    if category := product.identity.get("garage_category"):
        return "Chain & Drive" if category == "chain" else category.title()
    if category := product.identity.get("grocery_category"):
        return "Oils & Ghee" if category == "oils-ghee" else category.title()
    if category := product.identity.get("meat_category"):
        return category.title()
    if business_category in GOODS_CATEGORIES:
        return "Other"
    form = (product.identity.get("dosage_form") or "").casefold()
    for term, label in (("tab", "Tablets"), ("cap", "Capsules"), ("syrup", "Syrups")):
        if term in form:
            return label
    return "Other"


def price_for(batch):
    return batch.mrp if batch.retail_price is None else batch.retail_price


async def workshop_cart(db, data, business_category, *, lock=False):
    if business_category != "garage":
        if data.vehicle_type or data.workshop_job_id or getattr(data, "vehicle", None):
            raise HTTPException(422, "Vehicle details are only available for garage sales")
        return None
    if not data.vehicle_type:
        raise HTTPException(422, "Choose Bike or Car before billing")
    if vehicle := getattr(data, "vehicle", None):
        if vehicle.type != data.vehicle_type:
            raise HTTPException(422, "The vehicle type does not match the cart")
    if not data.workshop_job_id:
        return None
    job = await job_at_branch(db, data.branch_id, data.workshop_job_id, lock=lock)
    if job.vehicle_type != data.vehicle_type:
        raise HTTPException(422, "The job's vehicle type does not match the cart")
    if job.status in ("COMPLETED", "CANCELLED"):
        raise HTTPException(409, "This job is already completed or cancelled")
    return job


async def allocate(db, data, lock=False):
    ids = [str(item.product_id) for item in data.items]
    products = {row.id: row for row in await db.scalars(select(Product).where(Product.id.in_(ids)))}
    configured_units = {}
    if any(item.unit for item in data.items):
        configured_units = {(row.product_id, row.label): row.base_units for row in await db.scalars(
            select(ProductUnit).where(ProductUnit.product_id.in_(ids))
        )}
    stock = select(InventoryBatch).where(
        InventoryBatch.branch_id == str(data.branch_id), InventoryBatch.product_id.in_(ids),
        InventoryBatch.base_units > InventoryBatch.reserved_base_units, InventoryBatch.expiry_date >= today_india(),
    ).order_by(InventoryBatch.product_id, InventoryBatch.expiry_date, InventoryBatch.id)
    batches = defaultdict(list)
    for batch in await db.scalars(stock.with_for_update() if lock else stock):
        batches[batch.product_id].append(batch)
    allocations, lines = [], []
    for item in data.items:
        product = products.get(str(item.product_id))
        if not product:
            raise HTTPException(422, "A product in the cart is unavailable")
        if data.vehicle_type and (product.identity.get("vehicle_type") or "both") not in ("both", data.vehicle_type):
            raise HTTPException(422, f"{product.name} is not configured for this vehicle type")
        if is_service(product):
            if not data.vehicle_type or item.unit:
                raise HTTPException(422, "Services use job quantities")
            rate = Decimal(product.identity["service_rate"])
            allocations.append((product, None, item.quantity, rate))
            lines.append({"product_id": product.id, "name": product.name, "quantity": item.quantity, "stock_unit": "job",
                          "amount": str(rate * item.quantity)})
            continue
        multiplier = configured_units.get((product.id, item.unit.strip().casefold())) if item.unit else 1
        if not multiplier:
            raise HTTPException(422, f"The selected unit for {product.name} is no longer configured")
        requested_units = item.quantity * multiplier
        remaining, amount = requested_units, ZERO
        for batch in batches[product.id]:
            count = min(remaining, (batch.base_units - batch.reserved_base_units) // multiplier * multiplier)
            if not count:
                continue
            rate = price_for(batch)
            allocations.append((product, batch, count, rate))
            amount += stock_amount(rate, count, stock_unit(product))
            remaining -= count
            if not remaining:
                break
        if remaining:
            available = (requested_units - remaining) // multiplier
            unit_name = f"{item.unit.strip()} packs" if item.unit else "units"
            raise HTTPException(409, f"Only {available} sellable {unit_name} of {product.name} are available")
        lines.append({"product_id": product.id, "name": product.name, "quantity": requested_units,
                      "stock_unit": stock_unit(product), "amount": str(amount)})
    subtotal = sum((Decimal(line["amount"]) for line in lines), ZERO)
    if subtotal > MAX_MONEY:
        raise HTTPException(422, "Bill total exceeds the allowed amount")
    discount = (subtotal * data.discount_percent / 100).quantize(MONEY, rounding=ROUND_HALF_UP)
    prices = sorted((p.id, b.id if b else "", n, stock_unit(p) if b else "job", str(rate)) for p, b, n, rate in allocations)
    signature = (str(data.branch_id), prices, str(discount))
    if data.vehicle_type:
        signature += (data.vehicle_type, str(data.workshop_job_id or ""))
    token = sha256(repr(signature).encode()).hexdigest()
    return {"quote_id": token, "items": lines, "subtotal": str(subtotal), "discount": str(discount),
            "total": str(subtotal - discount)}, allocations


def view(sale, count=None):
    return {"id": sale.id, "invoice_number": sale.invoice_number, "customer": sale.customer,
            "customer_mobile": sale.customer_mobile,
            "vehicle": sale.vehicle, "workshop_job_id": sale.workshop_job_id,
            "payment_method": sale.payment_method, "subtotal": str(sale.subtotal), "discount": str(sale.discount),
            "total": str(sale.total), "sold_on": sale.sold_on, "created_at": sale.created_at.isoformat() + "Z",
            "status": "REFUNDED" if sale.refunded_at else "PAID", "item_count": count}


async def detail_view(db, sale):
    lines = await db.scalars(select(SaleLine).where(SaleLine.sale_id == sale.id)
                             .order_by(SaleLine.product_name, SaleLine.product_id, SaleLine.id))
    items = [{"product_id": line.product_id, "name": line.product_name, "quantity": line.quantity,
              "stock_unit": line.stock_unit, "unit_price": str(line.unit_price),
              "amount": str(stock_amount(line.unit_price, line.quantity, line.stock_unit))} for line in lines]
    return {**view(sale, len({item["product_id"] for item in items})), "items": items}


def add_sale_postings(db, sale, total_cost, day, reverse=False):
    entries = (("RECEIPTS_" + sale.payment_method, sale.total, ZERO), ("RETAIL_SALES", ZERO, sale.total),
               ("COST_OF_GOODS_SOLD", total_cost, ZERO), ("INVENTORY", ZERO, total_cost))
    for account, debit, credit in entries:
        if debit or credit:
            if reverse:
                debit, credit = credit, debit
            db.add(AccountingEntry(branch_id=sale.branch_id, reference_id=sale.id, account=account,
                                   debit=debit, credit=credit, posted_on=day))


@router.post("/sales/quote")
async def quote(data: Cart, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    await sales_access(context, actor, data.branch_id, "sales.create")
    await workshop_cart(context[0], data, context[2].category_code)
    preview, _ = await allocate(context[0], data)
    return preview


@router.post("/sales", status_code=201)
async def checkout(data: Checkout, idempotency_key: UUID = Header(alias="Idempotency-Key"),
                   actor: Actor = Depends(current_actor), context=Depends(tenant)):
    branch = await sales_access(context, actor, data.branch_id, "sales.create")
    db = context[0]
    branch_id = branch.id
    await db.scalar(select(Branch.id).where(Branch.id == branch_id).with_for_update())
    operation, key = "sales.checkout", str(idempotency_key)
    digest = sha256(data.model_dump_json().encode()).hexdigest()
    previous = await receipt(db, actor.id, operation, key, digest, lock=True)
    if previous:
        return await detail_view(db, await db.get(Sale, previous.result_id, with_for_update=True))
    settings = await db.get(BusinessSettings, 1)
    key_name = retail_settings_key(context[2].category_code)
    preferences = settings.settings.get(key_name, {}) if settings else {}
    if data.payment_method not in preferences.get("payment_methods", ["CASH", "UPI", "CARD"]):
        raise HTTPException(422, "This payment method is disabled in settings")
    job = await workshop_cart(db, data, context[2].category_code, lock=True)
    quoted, allocations = await allocate(db, data, lock=True)
    if quoted["quote_id"] != data.quote_id:
        raise HTTPException(409, "Stock or pricing changed. Refresh the bill before completing the sale.")
    day = today_india()
    year = day.year - (day.month < 4)
    sequence = await db.get(InvoiceSequence, (branch_id, year), with_for_update=True)
    if not sequence:
        prefix = (settings.settings.get("invoice_prefix") if settings else None) or "BILL"
        sequence = InvoiceSequence(branch_id=branch_id, financial_year=year, prefix=prefix, last_number=0)
        db.add(sequence)
    sequence.last_number += 1
    sale = Sale(
        branch_id=branch_id, financial_year=year, number=sequence.last_number,
        invoice_number=f"{sequence.prefix}-{year % 100:02d}-{sequence.last_number:04d}",
        sold_on=day, customer=data.customer.strip(), customer_mobile=data.customer_mobile,
        workshop_job_id=job.id if job else None,
        vehicle=job_vehicle(job) if job else data.vehicle.model_dump() if data.vehicle else
        {"type": data.vehicle_type, "number": "", "model": ""} if data.vehicle_type else None,
        payment_method=data.payment_method, created_by=actor.id,
        subtotal=Decimal(quoted["subtotal"]), discount=Decimal(quoted["discount"]), total=Decimal(quoted["total"]),
    )
    if job:
        sale.customer = job.customer
        sale.customer_mobile = job.customer_mobile
        job.status = "COMPLETED"
    db.add(sale)
    try:
        await db.flush()
        cost = ZERO
        for product, batch, quantity, rate in allocations:
            unit = stock_unit(product) if batch else "job"
            unit_cost = batch.purchase_price if batch else ZERO
            cost += stock_amount(unit_cost, quantity, unit)
            db.add(SaleLine(sale_id=sale.id, batch_id=batch.id if batch else None, product_id=product.id, product_name=product.name,
                            category=category_for(product, context[2].category_code), stock_unit=unit,
                            quantity=quantity, unit_price=rate, unit_cost=unit_cost))
            if batch:
                batch.base_units -= quantity
                db.add(InventoryMovement(branch_id=branch_id, batch_id=batch.id, kind="SALE", delta=-quantity,
                                         balance=batch.base_units, reason=sale.invoice_number, created_by=actor.id))
        if cost > MAX_MONEY:
            raise HTTPException(422, "Stock cost exceeds the allowed amount for one bill")
        add_sale_postings(db, sale, cost, day)
        db.add(IdempotencyRecord(actor_id=actor.id, operation=operation, request_key=key,
                                 payload_hash=digest, result_id=sale.id))
        await db.commit()
    except IntegrityError:
        await db.rollback()
        previous = await receipt(db, actor.id, operation, key, digest)
        if previous:
            return await detail_view(db, await db.get(Sale, previous.result_id))
        raise HTTPException(409, "Checkout changed concurrently. Refresh the bill and try again.") from None
    return await detail_view(db, sale)


@router.get("/sales")
async def history(branch_id: UUID, day: date | None = None, q: str = Query("", max_length=120),
                  offset: int = Query(0, ge=0), limit: int = Query(40, ge=1, le=100),
                  vehicle_type: VehicleType | None = None,
                  actor: Actor = Depends(current_actor), context=Depends(tenant)):
    await sales_access(context, actor, branch_id, "sales.view")
    db = context[0]
    filters = [Sale.branch_id == str(branch_id)]
    if day:
        filters.append(Sale.sold_on == day)
    if vehicle_type and context[2].category_code == "garage":
        filters.append(Sale.vehicle["type"].as_string() == vehicle_type)
    if term := q.strip():
        filters.append(or_(Sale.invoice_number.icontains(term, autoescape=True), Sale.customer.icontains(term, autoescape=True),
                           Sale.customer_mobile.icontains(term, autoescape=True),
                           func.replace(Sale.vehicle["number"].as_string(), " ", "").icontains("".join(term.split()), autoescape=True)))
    count = select(func.count(func.distinct(SaleLine.product_id))).where(SaleLine.sale_id == Sale.id).scalar_subquery()
    query = select(Sale, count).where(*filters).order_by(Sale.created_at.desc(), Sale.id.desc()).offset(offset).limit(limit)
    paid, total = (await db.execute(select(func.count(Sale.id), func.sum(Sale.total))
                                    .where(*filters, Sale.refunded_at.is_(None)))).one()
    return {"items": [view(sale, lines) for sale, lines in await db.execute(query)], "bills": paid,
            "total": str(total or ZERO), "average": str(((total or ZERO) / paid).quantize(MONEY) if paid else ZERO)}


async def find_sale(db, branch_id, sale_id, lock=False):
    statement = select(Sale).where(Sale.id == str(sale_id), Sale.branch_id == str(branch_id))
    sale = await db.scalar(statement.with_for_update() if lock else statement)
    if sale is None:
        raise HTTPException(404, "Bill not found")
    return sale


@router.get("/sales/{sale_id}")
async def detail(sale_id: UUID, branch_id: UUID, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    await sales_access(context, actor, branch_id, "sales.view")
    sale = await find_sale(context[0], branch_id, sale_id)
    return await detail_view(context[0], sale)


@router.post("/sales/{sale_id}/refund")
async def refund(sale_id: UUID, branch_id: UUID, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    await sales_access(context, actor, branch_id, "sales.refund")
    db = context[0]
    await db.scalar(select(Branch.id).where(Branch.id == str(branch_id)).with_for_update())
    sale = await find_sale(db, branch_id, sale_id, lock=True)
    if sale.refunded_at:
        return await detail_view(db, sale)
    lines = [] if context[2].category_code == "meat" else (
        await db.scalars(select(SaleLine).where(SaleLine.sale_id == sale.id).order_by(SaleLine.batch_id))
    ).all()
    for line in lines:
        if not line.batch_id:
            continue
        batch = await db.get(InventoryBatch, line.batch_id, with_for_update=True)
        if batch.base_units + line.quantity > MAX_STOCK:
            raise HTTPException(409, "A returned batch would exceed its allowed stock quantity")
        batch.base_units += line.quantity
        db.add(InventoryMovement(branch_id=sale.branch_id, batch_id=batch.id, kind="SALE_REFUND", delta=line.quantity,
                                 balance=batch.base_units, reason=sale.invoice_number, created_by=actor.id))
    sale.refunded_at = now()
    cost = sum((stock_amount(line.unit_cost, line.quantity, line.stock_unit) for line in lines), ZERO)
    add_sale_postings(db, sale, cost, today_india(), reverse=True)
    await db.commit()
    return await detail_view(db, sale)


@router.get("/sales-report")
async def report(branch_id: UUID, end: date | None = None, days: int = Query(7, ge=1, le=31),
                 product_id: UUID | None = None, vehicle_type: VehicleType | None = None,
                 actor: Actor = Depends(current_actor), context=Depends(tenant)):
    await sales_access(context, actor, branch_id, "sales.view" if product_id else "sales.reports")
    db = context[0]
    end = end or today_india()
    if (end - date.min).days < days - 1:
        raise HTTPException(422, "Choose a later report date")
    start = end - timedelta(days=days - 1)
    filters = [Sale.branch_id == str(branch_id), Sale.sold_on.between(start, end), Sale.refunded_at.is_(None)]
    if vehicle_type and context[2].category_code == "garage":
        filters.append(Sale.vehicle["type"].as_string() == vehicle_type)
    base = select(SaleLine).join(Sale, Sale.id == SaleLine.sale_id).where(*filters)
    if product_id:
        values = await db.execute(
            base.with_only_columns(Sale.sold_on, func.sum(SaleLine.quantity)).where(SaleLine.product_id == str(product_id))
            .group_by(Sale.sold_on)
        )
        return {"daily": [{"date": day, "units": units} for day, units in values]}
    daily = await db.execute(select(Sale.sold_on, func.sum(Sale.total), func.count(Sale.id))
                             .where(*filters).group_by(Sale.sold_on).order_by(Sale.sold_on))
    payment = await db.execute(select(Sale.payment_method, func.sum(Sale.total)).where(*filters).group_by(Sale.payment_method))
    basis = case((SaleLine.stock_unit.in_(FRACTIONAL_UNITS), 1000), else_=1)
    sale_amount = func.round(SaleLine.quantity * SaleLine.unit_price / basis, 2)
    line_cost = func.round(SaleLine.quantity * SaleLine.unit_cost / basis, 2)
    cost, units = (await db.execute(base.with_only_columns(func.sum(line_cost),
                                                         func.sum(SaleLine.quantity)))).one()
    # Allocate the bill discount proportionally so product revenues reconcile to total sales.
    revenue = func.coalesce(sale_amount * Sale.total / func.nullif(Sale.subtotal, 0), 0)
    goods = context[2].category_code in GOODS_CATEGORIES
    top = await db.execute(base.with_only_columns(SaleLine.product_id, func.max(SaleLine.product_name), SaleLine.stock_unit,
                                                 func.max(SaleLine.category),
                                                 func.sum(SaleLine.quantity), func.sum(revenue))
                           .group_by(SaleLine.product_id, SaleLine.stock_unit)
                           .order_by((func.sum(revenue) if goods else func.sum(SaleLine.quantity)).desc(), SaleLine.product_id).limit(50))
    categories = await db.execute(base.with_only_columns(SaleLine.category, func.sum(revenue if goods else SaleLine.quantity))
                                  .group_by(SaleLine.category))
    quantities = dict((await db.execute(base.with_only_columns(SaleLine.stock_unit, func.sum(SaleLine.quantity))
                                       .group_by(SaleLine.stock_unit))).all())
    items_sold = 0
    if goods:
        item_groups = base.with_only_columns(SaleLine.sale_id, SaleLine.product_id).group_by(SaleLine.sale_id, SaleLine.product_id)
        items_sold = await db.scalar(select(func.count()).select_from(item_groups.subquery()))
    named, walk_ins = (await db.execute(select(
        func.count(func.distinct(func.nullif(func.lower(Sale.customer), ""))),
        func.sum(case((Sale.customer == "", 1), else_=0)),
    ).where(*filters))).one()
    hourly = [0.0] * 24
    if days == 1:
        records = await db.execute(select(Sale.created_at, Sale.total).where(*filters))
        for timestamp, value in records:
            hourly[(timestamp + timedelta(hours=5, minutes=30)).hour] += float(value)
    series = [{"date": day, "amount": str(value), "bills": count} for day, value, count in daily]
    total = sum((Decimal(row["amount"]) for row in series), ZERO)
    return {"total": str(total), "profit": str(total - (cost or ZERO)), "bills": sum(row["bills"] for row in series),
            "units": units or 0, "customers": named + (walk_ins or 0), "daily": series, "hourly": hourly,
            "items_sold": items_sold,
            "quantity_totals": {unit: int(quantity) for unit, quantity in quantities.items()},
            "service_jobs": int(quantities.get("job", 0)),
            "payments": {method: str(value) for method, value in payment},
            "categories": {category: str(Decimal(str(value)).quantize(MONEY)) if goods else value for category, value in categories},
            "top": [{"product_id": id_, "name": name, "units": quantity, "stock_unit": unit, "category": category,
                     "amount": str(value.quantize(MONEY))} for id_, name, unit, category, quantity, value in top]}
