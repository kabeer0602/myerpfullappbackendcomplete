from datetime import timedelta
import hashlib
import hmac

import razorpay
from sqlalchemy import func, select, update

from app.database.base import now
from app.database.platform import Business, BusinessMember, PaymentOrder, SubscriptionPlan

DEFAULT_PLANS = (
    {
        "code": "trial",
        "name": "1 Month Free Trial Offer",
        "name_hi": "1 माह ट्रायल ऑफर",
        "description": "Limited-time launch offer · 1 month full ERP access for ₹1 via UPI or Card",
        "interval": "TRIAL",
        "amount_paise": 100,
        "duration_days": 30,
        "is_free": False,
        "active": True,
        "sort_order": 1,
    },
    {
        "code": "monthly",
        "name": "Monthly Plan",
        "name_hi": "मासिक प्लान",
        "description": "Full business ERP & billing · ₹199 / month via UPI or Card",
        "interval": "MONTHLY",
        "amount_paise": 19900,
        "duration_days": 30,
        "is_free": False,
        "active": True,
        "sort_order": 2,
    },
    {
        "code": "yearly",
        "name": "Yearly Plan",
        "name_hi": "वार्षिक प्लान",
        "description": "Full annual ERP access · ₹2,388 / year (₹199 × 12) via UPI or Card",
        "interval": "YEARLY",
        "amount_paise": 238800,
        "duration_days": 365,
        "is_free": False,
        "active": True,
        "sort_order": 3,
    },
    {
        "code": "free",
        "name": "Free Starter",
        "name_hi": "मुफ़्त प्लान",
        "description": "1 free shop workspace enabled by administrator",
        "interval": "FREE",
        "amount_paise": 0,
        "duration_days": 30,
        "is_free": True,
        "active": False,
        "sort_order": 4,
    },
)


def plan_view(plan: SubscriptionPlan) -> dict:
    return {
        "code": plan.code,
        "name": plan.name,
        "name_hi": plan.name_hi,
        "description": plan.description,
        "interval": plan.interval,
        "amount_paise": plan.amount_paise,
        "amount_inr": round(plan.amount_paise / 100, 2),
        "duration_days": plan.duration_days,
        "is_free": plan.is_free,
        "active": plan.active,
        "sort_order": plan.sort_order,
    }


def payment_view(order: PaymentOrder, business_name: str | None = None) -> dict:
    return {
        "id": order.id,
        "business_id": order.business_id,
        "business_name": business_name,
        "plan_code": order.plan_code,
        "razorpay_order_id": order.razorpay_order_id,
        "razorpay_payment_id": order.razorpay_payment_id,
        "payment_method": order.payment_method,
        "amount_paise": order.amount_paise,
        "amount_inr": round(order.amount_paise / 100, 2),
        "currency": order.currency,
        "receipt": order.receipt,
        "status": order.status,
        "failure_reason": order.failure_reason,
        "verified_at": order.verified_at.isoformat() + "Z" if order.verified_at else None,
        "created_at": order.created_at.isoformat() + "Z",
    }


async def ensure_default_plans(db) -> None:
    count = await db.scalar(select(func.count()).select_from(SubscriptionPlan))
    if count:
        return
    for spec in DEFAULT_PLANS:
        db.add(SubscriptionPlan(**spec))
    await db.flush()


async def _owned_plan_count(
    db, user_id: str, plan_codes: list[str], exclude_business_id: str | None = None
) -> int:
    if not plan_codes:
        return 0
    query = (
        select(func.count())
        .select_from(Business)
        .join(BusinessMember, BusinessMember.business_id == Business.id)
        .where(
            BusinessMember.user_id == user_id,
            BusinessMember.owner.is_(True),
            BusinessMember.active.is_(True),
            Business.plan_code.in_(plan_codes),
            Business.subscription_status == "ACTIVE",
        )
    )
    if exclude_business_id:
        query = query.where(Business.id != exclude_business_id)
    return int(await db.scalar(query) or 0)


async def user_free_plan_usage(db, user_id: str, exclude_business_id: str | None = None) -> int:
    free_codes = list(await db.scalars(select(SubscriptionPlan.code).where(SubscriptionPlan.is_free.is_(True))))
    return await _owned_plan_count(db, user_id, free_codes, exclude_business_id=exclude_business_id)


async def user_trial_plan_usage(db, user_id: str) -> int:
    trial_codes = list(
        await db.scalars(
            select(SubscriptionPlan.code).where(
                SubscriptionPlan.interval == "TRIAL",
                SubscriptionPlan.is_free.is_(False),
            )
        )
    )
    if not trial_codes:
        return 0
    paid_orders = int(
        await db.scalar(
            select(func.count())
            .select_from(PaymentOrder)
            .where(
                PaymentOrder.user_id == user_id,
                PaymentOrder.plan_code.in_(trial_codes),
                PaymentOrder.status == "PAID",
            )
        )
        or 0
    )
    if paid_orders > 0:
        return paid_orders
    return await _owned_plan_count(db, user_id, trial_codes)


async def apply_business_subscription(db, business_id: str, plan_code: str, duration_days: int) -> Business | None:
    business = await db.get(Business, business_id)
    if business is None:
        return None
    expires_at = now() + timedelta(days=duration_days)
    business.plan_code = plan_code
    business.subscription_status = "ACTIVE"
    business.subscription_expires_at = expires_at
    return business


def razorpay_client_for(request, key_id: str, key_secret: str):
    override = getattr(request.app.state, "razorpay", None)
    if override is not None:
        return override
    return razorpay.Client(auth=(key_id, key_secret))


def verify_razorpay_signature(order_id: str, payment_id: str, signature: str, key_secret: str) -> bool:
    payload = f"{order_id}|{payment_id}".encode("utf-8")
    expected = hmac.new(key_secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature.strip())


async def enforce_single_free_plan(db, active_free_code: str) -> None:
    await db.execute(
        update(SubscriptionPlan).where(SubscriptionPlan.code != active_free_code).values(is_free=False)
    )
