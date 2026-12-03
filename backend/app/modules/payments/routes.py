import asyncio
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from razorpay.errors import BadRequestError, GatewayError, ServerError
from sqlalchemy import desc, select

from app.database.base import now
from app.database.platform import Business, PaymentOrder, PlatformAudit, SubscriptionPlan
from app.dependencies import Actor, current_actor, limited, optional_actor, platform
from app.modules.businesses.service import business_view, owned_business
from app.modules.payments.schemas import FreePlanActivateInput, PaymentFailedInput
from app.modules.payments.service import (
    apply_business_subscription,
    ensure_default_plans,
    plan_view,
    razorpay_client_for,
    user_free_plan_usage,
    user_trial_plan_usage,
    verify_razorpay_signature,
)

public_router = APIRouter(tags=["Payments"])
router = APIRouter(prefix="/payments", tags=["Payments"])
plans_router = APIRouter(tags=["Plans"])


@plans_router.get("/plans")
async def list_plans(actor: Actor | None = Depends(optional_actor), db=Depends(platform)):
    await ensure_default_plans(db)
    await db.commit()
    rows = list(
        await db.scalars(
            select(SubscriptionPlan)
            .where(SubscriptionPlan.active.is_(True))
            .order_by(SubscriptionPlan.sort_order, SubscriptionPlan.code)
        )
    )
    free_used = await user_free_plan_usage(db, actor.id) if actor else 0
    trial_used = await user_trial_plan_usage(db, actor.id) if actor else 0
    has_active_free = any(plan.is_free for plan in rows)
    has_active_trial = any(plan.interval == "TRIAL" and not plan.is_free for plan in rows)
    return {
        "plans": [plan_view(row) for row in rows],
        "free_plan_limit": 1,
        "free_businesses_used": free_used,
        "free_plan_available": has_active_free and free_used < 1,
        "trial_plan_limit": 1,
        "trial_businesses_used": trial_used,
        "trial_plan_available": has_active_trial and trial_used < 1,
    }


async def _create_order_handler(
    request: Request,
    actor: Actor | None,
    db,
):
    await ensure_default_plans(db)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "Invalid JSON request body") from None
    if not isinstance(body, dict):
        raise HTTPException(400, "Request body must be a JSON object")

    plan_code = str(body.get("plan_code") or "").strip() or None
    business_id = str(body.get("business_id") or "").strip() or None
    currency = str(body.get("currency") or "INR").strip().upper() or "INR"
    payment_method = str(body.get("payment_method") or "").strip().upper() or None
    if payment_method and payment_method not in {"UPI", "CARD"}:
        raise HTTPException(400, "Choose UPI or CARD payment method")
    if len(currency) > 8 or not currency.isalpha():
        raise HTTPException(400, "Invalid currency code")

    if business_id:
        if not actor:
            raise HTTPException(401, "Sign in to link this payment to your business")
        await owned_business(db, actor.id, business_id)

    raw_amount = body.get("amount")
    if plan_code:
        plan = await db.get(SubscriptionPlan, plan_code)
        if not plan or not plan.active:
            raise HTTPException(400, "Selected subscription plan is not available")
        if plan.is_free or plan.amount_paise < 100:
            raise HTTPException(400, "Free plans do not require a Razorpay payment order")
        if plan.interval == "TRIAL" and actor and await user_trial_plan_usage(db, actor.id) >= 1:
            raise HTTPException(
                409,
                "You already used your ₹1 1-Month Trial Offer. Choose Monthly (₹199) or Yearly (₹2,388).",
            )
        amount_paise = plan.amount_paise
        if raw_amount is not None:
            try:
                submitted = int(raw_amount)
            except (TypeError, ValueError):
                raise HTTPException(400, "Amount must be an integer in paise") from None
            if isinstance(raw_amount, bool) or submitted != amount_paise:
                raise HTTPException(400, "Order amount does not match selected plan price")
    else:
        if raw_amount is None or isinstance(raw_amount, bool) or isinstance(raw_amount, float):
            raise HTTPException(400, "Amount in paise (>= 100) is required")
        try:
            amount_paise = int(raw_amount)
        except (TypeError, ValueError):
            raise HTTPException(400, "Amount must be an integer in paise") from None

    if amount_paise < 100:
        raise HTTPException(400, "Minimum order amount is 100 paise (Rs 1)")

    receipt = str(body.get("receipt") or f"rcpt_{uuid4().hex[:12]}").strip()[:40]
    if not receipt:
        receipt = f"rcpt_{uuid4().hex[:12]}"

    config = request.app.state.config
    key_id = (config.razorpay_key_id or "").strip()
    key_secret = config.razorpay_key_secret.get_secret_value().strip() if config.razorpay_key_secret else ""
    if not key_id or not key_secret:
        raise HTTPException(401, "Razorpay credentials are not configured")

    await limited(request, "create-order", actor.id if actor else receipt, attempts=20)
    client = razorpay_client_for(request, key_id, key_secret)
    order_payload = {
        "amount": amount_paise,
        "currency": currency,
        "receipt": receipt,
        "payment_capture": 1,
        "notes": {
            key: value
            for key, value in (
                ("plan_code", plan_code or ""),
                ("business_id", business_id or ""),
                ("payment_method", payment_method or ""),
            )
            if value
        },
    }
    try:
        razorpay_order = await asyncio.to_thread(client.order.create, order_payload)
    except BadRequestError as exc:
        detail = str(exc).lower()
        if any(token in detail for token in ("auth", "key_id", "unauthorized", "invalid key")):
            raise HTTPException(401, "Razorpay authentication failed") from None
        raise HTTPException(500, "Unable to create Razorpay order") from None
    except (GatewayError, ServerError, Exception) as exc:
        detail = str(exc).lower()
        if any(token in detail for token in ("auth", "unauthorized", "401")):
            raise HTTPException(401, "Razorpay authentication failed") from None
        raise HTTPException(500, "Razorpay order creation failed") from None

    order_id = str(razorpay_order["id"])
    db.add(
        PaymentOrder(
            business_id=business_id,
            user_id=actor.id if actor else None,
            plan_code=plan_code,
            razorpay_order_id=order_id,
            payment_method=payment_method,
            amount_paise=int(razorpay_order.get("amount", amount_paise)),
            currency=str(razorpay_order.get("currency", currency)),
            receipt=receipt,
            status="CREATED",
        )
    )
    if actor or business_id:
        db.add(
            PlatformAudit(
                actor_id=actor.id if actor else None,
                action="payment_order_created",
                subject_id=business_id or order_id,
            )
        )
    await db.commit()

    return {
        "order_id": order_id,
        "amount": int(razorpay_order.get("amount", amount_paise)),
        "currency": str(razorpay_order.get("currency", currency)),
        "receipt": receipt,
        "key_id": key_id,
    }


async def _verify_payment_handler(
    request: Request,
    actor: Actor | None,
    db,
):
    await ensure_default_plans(db)
    try:
        body = await request.json()
    except Exception:
        raise HTTPException(400, "Invalid JSON request body") from None
    if not isinstance(body, dict):
        raise HTTPException(400, "Request body must be a JSON object")

    order_id = str(body.get("razorpay_order_id") or "").strip()
    payment_id = str(body.get("razorpay_payment_id") or "").strip()
    signature = str(body.get("razorpay_signature") or "").strip()
    payment_method = str(body.get("payment_method") or "").strip().upper() or None
    req_business_id = str(body.get("business_id") or "").strip() or None
    req_plan_code = str(body.get("plan_code") or "").strip() or None

    if not order_id or not payment_id or not signature:
        raise HTTPException(400, "Missing razorpay_order_id, razorpay_payment_id, or razorpay_signature")

    config = request.app.state.config
    key_secret = config.razorpay_key_secret.get_secret_value().strip() if config.razorpay_key_secret else ""
    if not key_secret:
        raise HTTPException(401, "Razorpay credentials are not configured")

    order = await db.scalar(
        select(PaymentOrder).where(PaymentOrder.razorpay_order_id == order_id).with_for_update()
    )
    if not verify_razorpay_signature(order_id, payment_id, signature, key_secret):
        if order and order.status != "PAID":
            order.status = "FAILED"
            order.failure_reason = "Invalid payment signature"
            await db.commit()
        raise HTTPException(400, "Invalid payment signature")

    if order and order.status == "PAID":
        return {
            "verified": True,
            "status": "paid",
            "order_id": order.razorpay_order_id,
            "payment_id": order.razorpay_payment_id or payment_id,
            "plan_code": order.plan_code,
            "subscription_status": "ACTIVE",
        }

    resolved_business_id = (order.business_id if order else None) or req_business_id
    resolved_plan_code = (order.plan_code if order else None) or req_plan_code or "monthly"
    resolved_method = payment_method or (order.payment_method if order else None)

    if resolved_business_id and actor:
        await owned_business(db, actor.id, resolved_business_id)

    plan = await db.get(SubscriptionPlan, resolved_plan_code)
    duration_days = plan.duration_days if plan else (365 if resolved_plan_code == "yearly" else 30)

    if order:
        order.razorpay_payment_id = payment_id
        order.razorpay_signature = signature
        order.payment_method = resolved_method
        order.status = "PAID"
        order.failure_reason = None
        order.verified_at = now()
        if not order.business_id and resolved_business_id:
            order.business_id = resolved_business_id
        if not order.plan_code:
            order.plan_code = resolved_plan_code

    business = None
    if resolved_business_id:
        business = await apply_business_subscription(db, resolved_business_id, resolved_plan_code, duration_days)

    db.add(
        PlatformAudit(
            actor_id=(actor.id if actor else (order.user_id if order else None)),
            action="payment_verified",
            subject_id=resolved_business_id or order_id,
        )
    )
    await db.commit()

    return {
        "verified": True,
        "status": "paid",
        "order_id": order_id,
        "payment_id": payment_id,
        "plan_code": resolved_plan_code,
        "subscription_status": business.subscription_status if business else "ACTIVE",
        "subscription_expires_at": (
            business.subscription_expires_at.isoformat() + "Z"
            if business and business.subscription_expires_at
            else None
        ),
    }


@public_router.post("/create-order")
async def create_order_public(
    request: Request,
    actor: Actor | None = Depends(optional_actor),
    db=Depends(platform),
):
    return await _create_order_handler(request, actor, db)


@public_router.post("/verify-payment")
async def verify_payment_public(
    request: Request,
    actor: Actor | None = Depends(optional_actor),
    db=Depends(platform),
):
    return await _verify_payment_handler(request, actor, db)


@router.post("/create-order")
async def create_order_v1(
    request: Request,
    actor: Actor | None = Depends(optional_actor),
    db=Depends(platform),
):
    return await _create_order_handler(request, actor, db)


@router.post("/verify-payment")
async def verify_payment_v1(
    request: Request,
    actor: Actor | None = Depends(optional_actor),
    db=Depends(platform),
):
    return await _verify_payment_handler(request, actor, db)


@router.post("/activate-free")
async def activate_free_plan(
    data: FreePlanActivateInput,
    actor: Actor = Depends(current_actor),
    db=Depends(platform),
):
    await ensure_default_plans(db)
    business = await owned_business(db, actor.id, data.business_id)
    plan = await db.get(SubscriptionPlan, data.plan_code)
    if not plan or not plan.active or not plan.is_free or plan.amount_paise != 0:
        raise HTTPException(404, "Free plan is currently unavailable")

    used_count = await user_free_plan_usage(db, actor.id, exclude_business_id=business.id)
    if used_count >= 1:
        raise HTTPException(
            409,
            "You already used your 1 free plan. Choose the ₹1 Trial, ₹199 Monthly, or ₹2,388 Yearly plan.",
        )

    await apply_business_subscription(db, business.id, plan.code, plan.duration_days)
    db.add(
        PaymentOrder(
            business_id=business.id,
            user_id=actor.id,
            plan_code=plan.code,
            razorpay_order_id=f"free_{uuid4().hex[:20]}",
            payment_method="FREE",
            amount_paise=0,
            currency="INR",
            receipt=f"free_{business.id[:12]}",
            status="PAID",
            verified_at=now(),
        )
    )
    db.add(PlatformAudit(actor_id=actor.id, action="free_plan_activated", subject_id=business.id))
    await db.commit()
    await db.refresh(business)
    return business_view(business)


@router.post("/failed")
async def record_payment_failure(
    data: PaymentFailedInput,
    actor: Actor | None = Depends(optional_actor),
    db=Depends(platform),
):
    order = await db.scalar(
        select(PaymentOrder)
        .where(PaymentOrder.razorpay_order_id == data.razorpay_order_id)
        .with_for_update()
    )
    if not order:
        return {"recorded": False}
    if order.user_id and actor and order.user_id != actor.id:
        raise HTTPException(403, "Not authorized for this order")
    if order.status != "PAID":
        order.status = "FAILED"
        order.failure_reason = data.reason[:255]
        await db.commit()
    return {"recorded": True, "status": order.status}


@router.get("/businesses/{business_id}")
async def business_payments(
    business_id: str,
    limit: int = Query(15, ge=1, le=50),
    actor: Actor = Depends(current_actor),
    db=Depends(platform),
):
    await owned_business(db, actor.id, business_id)
    rows = list(
        await db.scalars(
            select(PaymentOrder)
            .where(PaymentOrder.business_id == business_id)
            .order_by(desc(PaymentOrder.created_at))
            .limit(limit)
        )
    )
    return [
        {
            "id": row.id,
            "order_id": row.razorpay_order_id,
            "payment_id": row.razorpay_payment_id,
            "plan_code": row.plan_code,
            "payment_method": row.payment_method,
            "amount_inr": round(row.amount_paise / 100, 2),
            "status": row.status,
            "created_at": row.created_at.isoformat() + "Z",
        }
        for row in rows
    ]
