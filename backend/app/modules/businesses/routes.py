from fastapi import APIRouter, Depends, HTTPException
from pydantic import ValidationError
from datetime import timedelta

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.database.platform import Business, BusinessCategory, BusinessMember, PlatformAudit, ProvisioningJob
from app.database.tenant import Branch, BranchAssignment, InventoryBatch, InvoiceSequence, PurchaseInvoice
from app.dependencies import Actor, current_actor, platform, tenant
from app.modules.businesses.schemas import BranchInput, Draft, ModeUpdate, Registration
from app.modules.businesses.categories import workspace_profile
from app.modules.businesses.service import MODES, authorized_branch, branch_view, business_view, can, category_or_error, owned_business, permissions_for
from app.modules.inventory.schemas import today_india

router = APIRouter(tags=["Businesses"])


@router.get("/business-categories")
async def categories(db=Depends(platform)):
    rows = await db.scalars(
        select(BusinessCategory).where(BusinessCategory.active.is_(True)).order_by(BusinessCategory.code)
    )
    return [{"code": row.code, "name": row.name, "name_hi": row.name_hi,
             "workspace": workspace_profile(row.code).view()} for row in rows]


@router.get("/business-types")
async def types():
    return MODES


@router.get("/businesses")
async def businesses(actor: Actor = Depends(current_actor), db=Depends(platform)):
    rows = await db.execute(
        select(Business, BusinessMember).join(BusinessMember, BusinessMember.business_id == Business.id)
        .where(BusinessMember.user_id == actor.id, BusinessMember.active.is_(True))
        .order_by(Business.created_at.desc()).limit(100)
    )
    return [business_view(business, member) for business, member in rows]


@router.post("/businesses", status_code=201)
async def create_draft(data: Draft, actor: Actor = Depends(current_actor), db=Depends(platform)):
    if data.category_code:
        await category_or_error(db, data.category_code)
    business = Business(
        name=data.name or "", category_code=data.category_code,
        business_type=data.business_type, registration=data.model_dump(exclude_none=True),
    )
    db.add(business)
    await db.flush()
    member = BusinessMember(business_id=business.id, user_id=actor.id, owner=True)
    db.add(member)
    await db.commit()
    return business_view(business, member)


@router.patch("/businesses/{business_id}")
async def update_draft(business_id: str, data: Draft, actor: Actor = Depends(current_actor), db=Depends(platform)):
    business = await owned_business(db, actor.id, business_id)
    if business.status != "DRAFT":
        raise HTTPException(409, "Only draft registrations can be edited")
    if data.category_code:
        await category_or_error(db, data.category_code)
    changes = data.model_dump(exclude_unset=True)
    business.registration = {**business.registration, **changes}
    business.name = business.registration.get("name") or ""
    business.category_code = business.registration.get("category_code")
    business.business_type = business.registration.get("business_type")
    member = await db.get(BusinessMember, (business.id, actor.id))
    await db.commit()
    return business_view(business, member)


@router.patch("/businesses/{business_id}/mode")
async def change_mode(business_id: str, data: ModeUpdate, actor: Actor = Depends(current_actor), db=Depends(platform)):
    business = await owned_business(db, actor.id, business_id)
    if business.status != "ACTIVE":
        raise HTTPException(409, "Business must be active")
    business.business_type = data.business_type
    business.registration = {**business.registration, "business_type": data.business_type}
    db.add(PlatformAudit(actor_id=actor.id, subject_id=business.id, action="business_mode_changed"))
    await db.commit()
    return business_view(business)


@router.post("/businesses/{business_id}/activate", status_code=202)
async def activate(business_id: str, actor: Actor = Depends(current_actor), db=Depends(platform)):
    business = await owned_business(db, actor.id, business_id)
    if business.status in ("PENDING", "PROVISIONING", "MIGRATING", "ACTIVE"):
        return business_view(business)
    if business.status not in ("DRAFT", "FAILED"):
        raise HTTPException(409, "Activation is unavailable for this business")
    try:
        registration = Registration.model_validate(business.registration)
    except ValidationError as error:
        fields = [".".join(str(item) for item in problem["loc"]) for problem in error.errors()]
        raise HTTPException(422, {"message": "Complete business registration", "fields": fields}) from None
    await category_or_error(db, registration.category_code)
    if workspace_profile(registration.category_code).drug_licence_required and not (registration.drug_licence_number or "").strip():
        raise HTTPException(422, {"message": "Enter the drug licence number", "fields": ["drug_licence_number"]})
    business.registration = registration.model_dump(mode="json")
    business.status = "PENDING"
    job = await db.get(ProvisioningJob, business.id)
    if job:
        job.status = "PENDING"
        job.failure_code = None
    else:
        db.add(ProvisioningJob(business_id=business.id))
    db.add(PlatformAudit(actor_id=actor.id, subject_id=business.id, action="provisioning_requested"))
    await db.commit()
    return business_view(business)


@router.get("/businesses/{business_id}/branches")
async def branches(actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, membership, _ = context
    permissions = await permissions_for(db, actor.id)
    if "branches.view" not in permissions:
        raise HTTPException(403, "Branch access required")
    query = select(Branch).where(Branch.active.is_(True)).order_by(Branch.name).limit(100)
    if not membership.owner:
        query = query.join(BranchAssignment, BranchAssignment.branch_id == Branch.id).where(
            BranchAssignment.user_id == actor.id
        )
    return [branch_view(branch, permissions) for branch in await db.scalars(query)]


@router.get("/businesses/{business_id}/branches/{branch_id}/overview")
async def branch_overview(branch_id: str, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, membership, _ = context
    branch = await authorized_branch(db, membership, actor.id, branch_id, "branches.view")
    permissions = await permissions_for(db, actor.id)
    result = {}
    if "inventory.view" in permissions:
        today = today_india()
        in_stock = (InventoryBatch.branch_id == branch.id, InventoryBatch.base_units > 0)
        result["stock_items"] = await db.scalar(select(func.count(func.distinct(InventoryBatch.product_id))).where(
            *in_stock, InventoryBatch.expiry_date >= today,
        ))
        result["expiring_lots"] = await db.scalar(select(func.count()).select_from(InventoryBatch).where(
            *in_stock, InventoryBatch.expiry_date.between(today, today + timedelta(days=30)),
        ))
    if "purchases.view" in permissions:
        result["purchase_invoices"] = await db.scalar(select(func.count()).select_from(PurchaseInvoice).where(
            PurchaseInvoice.branch_id == branch.id,
        ))
    return result


@router.post("/businesses/{business_id}/branches", status_code=201)
async def create_branch(data: BranchInput, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db, _, business = context
    if not await can(db, actor.id, "branches.create"):
        raise HTTPException(403, "Branch management access required")
    branch = Branch(**data.model_dump())
    db.add(branch)
    try:
        await db.flush()
        db.add(InvoiceSequence(branch_id=branch.id, financial_year=business.registration["financial_year"],
                               prefix=business.registration["invoice_prefix"]))
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "Branch code is already in use") from None
    return branch_view(branch, await permissions_for(db, actor.id))
