import asyncio
from uuid import UUID

from cryptography.fernet import Fernet
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.database.catalogue import DataSource, Medicine, Submission
from app.database.base import now
from app.database.platform import Business, BusinessCategory, PaymentOrder, PlatformAdmin, PlatformAudit, SubscriptionPlan, User
from app.dependencies import Actor, admin, catalogue, limited, platform
from app.modules.auth.schemas import PasswordLogin, Tokens
from app.modules.auth.security import DUMMY_HASH, create_session, matches_password
from app.modules.auth.service import identity_filter
from app.modules.auth.totp import accepted_counter
from app.modules.businesses.schemas import CategoryInput
from app.modules.medicines.schemas import Review, SourceInput
from app.modules.medicines.service import review_submission, submission_view
from app.modules.payments.schemas import PlanUpdateInput
from app.modules.payments.service import (
    enforce_single_free_plan,
    ensure_default_plans,
    payment_view,
    plan_view,
)

router = APIRouter(prefix="/admin", tags=["Administration"])


class AdminLogin(PasswordLogin):
    code: str = Field(pattern=r"^[0-9]{6}$")
    device_name: str = "Admin web"


@router.post("/login", response_model=Tokens)
async def login(data: AdminLogin, request: Request, db=Depends(platform)):
    await limited(request, "admin-login", data.identifier, attempts=7)
    config = request.app.state.config
    user = await db.scalar(select(User).where(identity_filter(data.identifier)).with_for_update())
    valid = await asyncio.to_thread(matches_password, user.password_hash if user else DUMMY_HASH, data.password)
    failure = HTTPException(401, "Invalid administrator credentials or authenticator code")
    if not valid or not user or not user.active or not user.email_verified_at or not user.mobile_verified_at:
        raise failure
    assignment = await db.scalar(select(PlatformAdmin).where(PlatformAdmin.user_id == user.id).with_for_update())
    if not assignment or not assignment.active:
        raise failure
    cipher = Fernet(config.tenant_key.get_secret_value().encode())
    step = accepted_counter(cipher.decrypt(assignment.totp_credential.encode()).decode(), data.code,
                            assignment.totp_last_step)
    if step is None:
        db.add(PlatformAudit(actor_id=user.id, action="administrator_mfa_failed"))
        await db.commit()
        raise failure
    assignment.totp_last_step = step
    tokens = await create_session(db, user, data.device_name, config, admin_mfa_at=now())
    db.add(PlatformAudit(actor_id=user.id, action="administrator_login"))
    await db.commit()
    return tokens


@router.get("/me")
async def profile(actor: Actor = Depends(admin)):
    return {"id": actor.id, "full_name": actor.full_name, "email": actor.email}


@router.get("/summary")
async def summary(actor: Actor = Depends(admin), db=Depends(platform), master=Depends(catalogue)):
    statuses = dict((await db.execute(select(Business.status, func.count()).group_by(Business.status))).all())
    return {"businesses": sum(statuses.values()), "active_businesses": statuses.get("ACTIVE", 0),
            "users": await db.scalar(select(func.count()).select_from(User)),
            "medicines": await master.scalar(select(func.count()).select_from(Medicine)),
            "pending_submissions": await master.scalar(select(func.count()).select_from(Submission).where(
                Submission.status.in_(("PENDING", "UNDER_REVIEW")))),
            "provisioning": sum(statuses.get(status, 0) for status in ("PENDING", "PROVISIONING", "MIGRATING")),
            "provisioning_failed": statuses.get("FAILED", 0)}


@router.get("/categories")
async def categories(actor: Actor = Depends(admin), db=Depends(platform)):
    rows = await db.scalars(select(BusinessCategory).order_by(BusinessCategory.code))
    return [{"code": row.code, "name": row.name, "name_hi": row.name_hi, "active": row.active} for row in rows]


@router.put("/categories/{code}")
async def save_category(
    code: str, data: CategoryInput, actor: Actor = Depends(admin), db=Depends(platform),
):
    if not code or len(code) > 32 or not all(char.isascii() and (char.isalnum() or char == "_") for char in code):
        raise HTTPException(422, "Invalid category code")
    await db.merge(BusinessCategory(code=code, **data.model_dump()))
    db.add(PlatformAudit(actor_id=actor.id, action="category_updated", subject_id=code))
    await db.commit()
    return {"code": code, **data.model_dump()}


@router.get("/sources")
async def sources(actor: Actor = Depends(admin), db=Depends(catalogue)):
    rows = await db.scalars(select(DataSource).where(DataSource.enabled.is_(True)).order_by(DataSource.name))
    return [{"id": row.id, "name": row.name, "reference": row.reference,
             "permission_reference": row.permission_reference} for row in rows]


@router.post("/sources", status_code=201)
async def create_source(data: SourceInput, actor: Actor = Depends(admin), db=Depends(catalogue)):
    source = DataSource(**data.model_dump())
    db.add(source)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "A source with this name already exists") from None
    return {"id": source.id, **data.model_dump()}


@router.get("/submissions")
async def submissions(
    actor: Actor = Depends(admin), db=Depends(catalogue), limit: int = Query(30, ge=1, le=100),
):
    rows = await db.scalars(
        select(Submission).where(Submission.status.in_(("PENDING", "UNDER_REVIEW")))
        .order_by(Submission.created_at, Submission.id).limit(limit)
    )
    return [submission_view(row) for row in rows]


@router.post("/submissions/{submission_id}/review")
async def review(submission_id: UUID, data: Review, actor: Actor = Depends(admin), db=Depends(catalogue)):
    try:
        result = await review_submission(db, str(submission_id), data, actor.id)
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "Review conflicts with an existing master entry") from None
    return submission_view(result)


@router.get("/plans")
async def list_admin_plans(actor: Actor = Depends(admin), db=Depends(platform)):
    await ensure_default_plans(db)
    await db.commit()
    rows = await db.scalars(
        select(SubscriptionPlan).order_by(SubscriptionPlan.sort_order, SubscriptionPlan.code)
    )
    return [plan_view(row) for row in rows]


@router.put("/plans/{code}")
async def save_admin_plan(
    code: str,
    data: PlanUpdateInput,
    actor: Actor = Depends(admin),
    db=Depends(platform),
):
    if not code or len(code) > 32 or not all(char.isascii() and (char.isalnum() or char in "_-") for char in code):
        raise HTTPException(422, "Invalid plan code")
    if data.is_free and data.amount_paise != 0:
        raise HTTPException(422, "Free plan price must be 0")
    if not data.is_free and data.amount_paise < 100:
        raise HTTPException(422, "Paid plans must cost at least Rs 1 (100 paise)")

    await ensure_default_plans(db)
    if data.is_free:
        await enforce_single_free_plan(db, code)

    plan = await db.get(SubscriptionPlan, code)
    payload = data.model_dump()
    if plan is None:
        plan = SubscriptionPlan(code=code, **payload)
        db.add(plan)
    else:
        for key, value in payload.items():
            setattr(plan, key, value)
    db.add(PlatformAudit(actor_id=actor.id, action="plan_updated", subject_id=code))
    await db.commit()
    await db.refresh(plan)
    return plan_view(plan)


@router.get("/payments")
async def list_admin_payments(
    actor: Actor = Depends(admin),
    db=Depends(platform),
    limit: int = Query(50, ge=1, le=100),
):
    rows = (
        await db.execute(
            select(PaymentOrder, Business.name)
            .outerjoin(Business, Business.id == PaymentOrder.business_id)
            .order_by(PaymentOrder.created_at.desc())
            .limit(limit)
        )
    ).all()
    return [payment_view(order, business_name) for order, business_name in rows]
