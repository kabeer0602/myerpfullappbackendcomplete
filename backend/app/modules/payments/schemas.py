from typing import Literal

from pydantic import Field

from app.modules.auth.schemas import Input

PaymentMethod = Literal["UPI", "CARD", "FREE"]
PlanInterval = Literal["FREE", "TRIAL", "MONTHLY", "YEARLY"]


class PlanUpdateInput(Input):
    name: str = Field(min_length=2, max_length=120)
    name_hi: str = Field(min_length=2, max_length=120)
    description: str = Field(default="", max_length=255)
    interval: PlanInterval = "MONTHLY"
    amount_paise: int = Field(ge=0, le=100_000_000)
    duration_days: int = Field(ge=1, le=3650)
    is_free: bool = False
    active: bool = True
    sort_order: int = Field(default=10, ge=0, le=1000)


class FreePlanActivateInput(Input):
    business_id: str = Field(min_length=1, max_length=36)
    plan_code: str = Field(default="free", min_length=1, max_length=32)


class PaymentFailedInput(Input):
    razorpay_order_id: str = Field(min_length=1, max_length=64)
    reason: str = Field(default="Payment cancelled or failed", max_length=255)
