import hashlib
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy import String, cast, func, literal, or_, select, union_all
from sqlalchemy.exc import IntegrityError

from app.database.tenant import AccountingEntry, Branch, IdempotencyRecord, Product, ProductUnit
from app.database.tenant import PendingPurchase, PurchaseInvoice, PurchaseLine, Supplier, SupplierLedger
from app.dependencies import Actor, current_actor, tenant
from app.modules.businesses.categories import GOODS_CATEGORIES, workspace_profile
from app.modules.businesses.service import authorized_branch
from app.modules.inventory.routes import receipt
from app.modules.inventory.schemas import UNDATED_STOCK, today_india
from app.modules.inventory.measurements import FRACTIONAL_UNITS, stock_unit
from app.modules.workshop.schemas import is_service
from app.modules.purchases.schemas import PurchaseInput, SupplierInput
from app.modules.purchases.service import MONEY, line_amount, post_item

router = APIRouter(prefix="/businesses/{business_id}", tags=["Purchases"])


def supplier_view(supplier):
    return {"id": supplier.id, "name": supplier.name, **supplier.details}


def purchase_view(row):
    return {"id": row.id, "branch_id": row.branch_id, "supplier_id": row.supplier_id,
            "supplier_name": row.supplier_name, "invoice_number": row.invoice_number,
            "invoice_date": row.invoice_date, "net_amount": str(row.net_amount.quantize(MONEY)),
            "tax_amount": str(row.tax_amount.quantize(MONEY)), "total": str(row.total.quantize(MONEY)), "notes": row.notes}


def pending_view(row, supplier_name):
    return {"id": row.id, "branch_id": row.branch_id, "supplier_id": row.supplier_id,
            "supplier_name": supplier_name, "invoice_number": row.invoice_number,
            "invoice_date": row.payload["invoice_date"], "total": row.payload["total"], "status": "PENDING",
            "notes": row.payload.get("notes", "")}


@router.get("/purchase-register")
async def register_view(branch_id: UUID, supplier_id: UUID | None = None, q: str = Query("", max_length=160),
                        status: str = Query("all", pattern="^(all|received|pending)$"),
                        limit: int = Query(40, ge=1, le=100), offset: int = Query(0, ge=0),
                        actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, member, _ = context
    await authorized_branch(db, member, actor.id, str(branch_id), "purchases.view")
    posted_filters = [PurchaseInvoice.branch_id == str(branch_id)]
    pending_filters = [PendingPurchase.branch_id == str(branch_id)]
    if supplier_id:
        posted_filters.append(PurchaseInvoice.supplier_id == str(supplier_id))
        pending_filters.append(PendingPurchase.supplier_id == str(supplier_id))
    month = today_india().replace(day=1)
    monthly = await db.scalar(select(func.sum(PurchaseInvoice.total)).where(*posted_filters, PurchaseInvoice.invoice_date >= month))
    pending_total = await db.scalar(select(func.sum(PendingPurchase.payload["total"].as_string().cast(PurchaseInvoice.total.type)))
                                    .where(*pending_filters))
    if term := q.strip():
        posted_filters.append(or_(PurchaseInvoice.invoice_number.icontains(term, autoescape=True),
                                  PurchaseInvoice.supplier_name.icontains(term, autoescape=True)))
        pending_filters.append(or_(PendingPurchase.invoice_number.icontains(term, autoescape=True),
                                   Supplier.name.icontains(term, autoescape=True)))
    pending_base = select(PendingPurchase, Supplier.name).join(Supplier, Supplier.id == PendingPurchase.supplier_id)
    received_count = await db.scalar(select(func.count()).select_from(PurchaseInvoice).where(*posted_filters))
    pending_count = await db.scalar(pending_base.with_only_columns(func.count()).where(*pending_filters))
    posted_keys = select(PurchaseInvoice.id, cast(PurchaseInvoice.invoice_date, String(10)).label("date"),
                         literal(False).label("pending")).where(*posted_filters)
    pending_keys = pending_base.with_only_columns(PendingPurchase.id,
        PendingPurchase.payload["invoice_date"].as_string().label("date"), literal(True).label("pending")).where(*pending_filters)
    order = (posted_keys if status == "received" else pending_keys if status == "pending"
             else union_all(posted_keys, pending_keys)).subquery()
    keys = (await db.execute(select(order.c.id, order.c.pending)
                            .order_by(order.c.date.desc(), order.c.id.desc()).offset(offset).limit(limit))).all()
    posted_ids = [id_ for id_, is_pending in keys if not is_pending]
    pending_ids = [id_ for id_, is_pending in keys if is_pending]
    items = {}
    if posted_ids:
        rows = await db.scalars(select(PurchaseInvoice).where(PurchaseInvoice.id.in_(posted_ids)))
        items.update((row.id, {**purchase_view(row), "status": "RECEIVED"}) for row in rows)
    if pending_ids:
        rows = await db.execute(pending_base.where(PendingPurchase.id.in_(pending_ids)))
        items.update((row.id, pending_view(row, name)) for row, name in rows)
    return {"items": [items[id_] for id_, _ in keys], "received": received_count, "pending": pending_count,
            "pending_total": str(pending_total or 0), "monthly_total": str(monthly or 0)}


@router.get("/suppliers")
async def suppliers(branch_id: UUID, q: str = Query("", max_length=160), limit: int = Query(50, ge=1, le=100),
                    actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, member, _ = context
    await authorized_branch(db, member, actor.id, str(branch_id), "purchases.view")
    query = select(Supplier).where(Supplier.active.is_(True)).order_by(Supplier.name).limit(limit)
    if q.strip():
        query = query.where(Supplier.name.startswith(q.strip(), autoescape=True))
    return [supplier_view(row) for row in await db.scalars(query)]


@router.post("/suppliers", status_code=201)
async def create_supplier(data: SupplierInput, branch_id: UUID,
                          actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, member, _ = context
    await authorized_branch(db, member, actor.id, str(branch_id), "purchases.create")
    if len(data.name.strip()) < 2:
        raise HTTPException(422, "Enter a supplier name")
    supplier = Supplier(name=data.name.strip(), details=data.model_dump(mode="json", exclude={"name"}))
    db.add(supplier)
    await db.commit()
    return supplier_view(supplier)


@router.get("/purchases")
async def history(branch_id: UUID, limit: int = Query(50, ge=1, le=100),
                  actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, member, _ = context
    await authorized_branch(db, member, actor.id, str(branch_id), "purchases.view")
    invoices = await db.scalars(select(PurchaseInvoice).where(PurchaseInvoice.branch_id == str(branch_id))
                                .order_by(PurchaseInvoice.invoice_date.desc(), PurchaseInvoice.id).limit(limit))
    return [purchase_view(row) for row in invoices]


@router.get("/purchases/{invoice_id}")
async def detail(invoice_id: UUID, branch_id: UUID, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, member, _ = context
    await authorized_branch(db, member, actor.id, str(branch_id), "purchases.view")
    row = await db.get(PurchaseInvoice, str(invoice_id))
    if not row or row.branch_id != str(branch_id):
        draft = await db.get(PendingPurchase, str(invoice_id))
        if not draft or draft.branch_id != str(branch_id):
            raise HTTPException(404, "Purchase not found")
        supplier = await db.get(Supplier, draft.supplier_id)
        products = {row.id: row for row in await db.scalars(select(Product).where(
            Product.id.in_([item["product_id"] for item in draft.payload["items"]])
        ))}
        return {**pending_view(draft, supplier.name), "items": [
            {**item, "product_name": products[item["product_id"]].name, "base_units": None,
             "stock_unit": stock_unit(products[item["product_id"]])}
            for item in draft.payload["items"]
        ]}
    lines = await db.execute(select(PurchaseLine, Product).join(Product, Product.id == PurchaseLine.product_id)
                             .where(PurchaseLine.invoice_id == row.id).order_by(PurchaseLine.product_name, PurchaseLine.batch_number))
    return {**purchase_view(row), "items": [
        {"product_id": line.product_id, "product_name": line.product_name, "batch_id": line.batch_id,
         "batch_number": line.batch_number, "expiry_date": None if line.expiry_date == UNDATED_STOCK else line.expiry_date,
         "quantity": line.quantity,
         "free_quantity": line.free_quantity, "unit": line.unit_label, "base_units": line.base_units, "stock_unit": stock_unit(product),
         "purchase_rate": str(line.purchase_rate), "tax_amount": str(line.tax_amount),
         "discount_amount": str(line.discount_amount)}
        for line, product in lines
    ]}


@router.post("/purchases", status_code=201)
async def create_invoice(data: PurchaseInput, idempotency_key: UUID = Header(alias="Idempotency-Key"),
                         pending: bool = False, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    return await post_invoice(data, actor, context, str(idempotency_key), pending=pending)


@router.post("/purchases/{invoice_id}/receive", status_code=201)
async def receive_purchase(invoice_id: UUID, branch_id: UUID, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, member, _ = context
    await authorized_branch(db, member, actor.id, str(branch_id), "purchases.create")
    draft = await db.get(PendingPurchase, str(invoice_id))
    if not draft or draft.branch_id != str(branch_id):
        invoice = await db.get(PurchaseInvoice, str(invoice_id))
        if invoice and invoice.branch_id == str(branch_id):
            return purchase_view(invoice)
        raise HTTPException(404, "Pending purchase not found")
    return await post_invoice(PurchaseInput.model_validate(draft.payload), actor, context, draft.id, draft_id=draft.id)


async def post_invoice(data, actor, context, key, *, pending=False, draft_id=None):
    db, membership, business = context
    branch_id, supplier_id = str(data.branch_id), str(data.supplier_id)
    await authorized_branch(db, membership, actor.id, branch_id, "purchases.create")
    if workspace_profile(business.category_code).expiry_required and any(
        item.expiry_date in (None, UNDATED_STOCK) for item in data.items
    ):
        raise HTTPException(422, "Enter an expiry date for each item in this business category")
    stable = hashlib.sha256(data.model_dump_json().encode()).hexdigest()
    operation = "purchases.pending" if pending else "purchases.post"
    await db.scalar(select(Branch).where(Branch.id == branch_id).with_for_update())
    previous = await receipt(db, actor.id, operation, key, stable, lock=True)
    if previous:
        if pending:
            draft = await db.get(PendingPurchase, previous.result_id, with_for_update=True)
            if draft:
                return pending_view(draft, (await db.get(Supplier, draft.supplier_id)).name)
        return purchase_view(await db.get(PurchaseInvoice, previous.result_id, with_for_update=True))
    supplier = await db.get(Supplier, supplier_id)
    if not supplier or not supplier.active:
        raise HTTPException(404, "Supplier not found")
    products = {product.id: product for product in await db.scalars(
        select(Product).where(Product.id.in_({str(item.product_id) for item in data.items}))
    )}
    if len(products) != len({item.product_id for item in data.items}):
        raise HTTPException(422, "A purchase item references an unavailable product")
    for item in data.items:
        product = products[str(item.product_id)]
        if is_service(product):
            raise HTTPException(422, "Services cannot be received as stock")
        if item.weighed != (business.category_code in GOODS_CATEGORIES and stock_unit(product) in FRACTIONAL_UNITS):
            raise HTTPException(422, "The purchase quantity must use the product's stock unit")
    net = sum((line_amount(item) for item in data.items), Decimal("0"))
    tax = sum((item.tax_amount for item in data.items), Decimal("0")).quantize(MONEY)
    year = data.invoice_date.year if data.invoice_date.month >= 4 else data.invoice_date.year - 1
    number = data.invoice_number.strip()
    # Serialize the supplier invoice identity across branches as well as within a branch.
    await db.scalar(select(Supplier.id).where(Supplier.id == supplier_id).with_for_update())
    invoice_id = await db.scalar(select(PurchaseInvoice.id).where(
        PurchaseInvoice.supplier_id == supplier_id, PurchaseInvoice.financial_year == year,
        PurchaseInvoice.invoice_number == number,
    ).with_for_update())
    draft = await db.scalar(select(PendingPurchase).where(
        PendingPurchase.supplier_id == supplier_id, PendingPurchase.financial_year == year,
        PendingPurchase.invoice_number == number,
    ).with_for_update())
    if draft_id and invoice_id == draft_id:
        return purchase_view(await db.get(PurchaseInvoice, invoice_id, with_for_update=True))
    if invoice_id or (draft and draft.id != draft_id):
        raise HTTPException(409, "This supplier invoice number is already in use")
    if draft_id and not draft:
        raise HTTPException(409, "Pending invoice is unavailable")
    if pending:
        draft = PendingPurchase(branch_id=branch_id, supplier_id=supplier_id, invoice_number=number,
                                financial_year=year, payload=data.model_dump(mode="json"))
        db.add(draft)
        await db.flush()
        db.add(IdempotencyRecord(actor_id=actor.id, operation=operation, request_key=key,
                                 payload_hash=stable, result_id=draft.id))
        await db.commit()
        return pending_view(draft, supplier.name)
    invoice = PurchaseInvoice(
        **({"id": draft_id} if draft_id else {}),
        branch_id=branch_id, supplier_id=supplier.id, supplier_name=supplier.name,
        invoice_number=data.invoice_number.strip(), invoice_date=data.invoice_date, financial_year=year,
        net_amount=net, tax_amount=tax, total=data.total, notes=data.notes.strip(), created_by=actor.id,
    )
    try:
        db.add(invoice)
        await db.flush()
        for item in sorted(data.items, key=lambda line: (str(line.product_id), line.batch_number.casefold(), line.expiry_date or UNDATED_STOCK)):
            unit = None
            if item.unit:
                unit = await db.get(ProductUnit, (str(item.product_id), item.unit.strip().casefold()))
                if not unit:
                    raise HTTPException(422, "A purchase item uses an unknown product unit")
            await post_item(db, invoice, item, actor, products[str(item.product_id)], unit)
        if invoice.total:
            db.add(SupplierLedger(branch_id=branch_id, supplier_id=supplier.id, invoice_id=invoice.id,
                                  increase=invoice.total, posted_on=invoice.invoice_date))
        for account, debit, credit in (("INVENTORY", net, Decimal("0")),
                                       ("PURCHASE_TAX_RECORDED", tax, Decimal("0")),
                                       ("SUPPLIER_PAYABLE", Decimal("0"), invoice.total)):
            if debit or credit:
                db.add(AccountingEntry(branch_id=branch_id, reference_id=invoice.id, account=account,
                                       debit=debit, credit=credit, posted_on=invoice.invoice_date))
        db.add(IdempotencyRecord(actor_id=actor.id, operation=operation, request_key=key,
                                 payload_hash=stable, result_id=invoice.id))
        if draft:
            await db.delete(draft)
        await db.commit()
    except IntegrityError:
        await db.rollback()
        previous = await receipt(db, actor.id, operation, key, stable)
        if previous:
            return purchase_view(await db.get(PurchaseInvoice, previous.result_id))
        raise HTTPException(409, "Invoice number or stock changed concurrently. Check the purchase history.") from None
    return purchase_view(invoice)


@router.get("/suppliers/{supplier_id}/ledger")
async def ledger(supplier_id: UUID, branch_id: UUID, limit: int = Query(50, ge=1, le=100),
                 actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, membership, _ = context
    await authorized_branch(db, membership, actor.id, str(branch_id), "purchases.view")
    supplier = await db.get(Supplier, str(supplier_id))
    if not supplier:
        raise HTTPException(404, "Supplier not found")
    records = await db.scalars(select(SupplierLedger).where(
        SupplierLedger.supplier_id == str(supplier_id), SupplierLedger.branch_id == str(branch_id)
    ).order_by(SupplierLedger.posted_on.desc(), SupplierLedger.id).limit(limit))
    return [{"invoice_id": row.invoice_id, "increase": str(row.increase), "posted_on": row.posted_on} for row in records]
