from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, field_validator

from app.database.tenant import BusinessSettings
from app.dependencies import Actor, current_actor, tenant
from app.modules.auth.schemas import Input
from app.modules.businesses.categories import retail_settings_key
from app.modules.sales.routes import Payment, sales_access
from app.modules.workshop.schemas import GarageMode

router = APIRouter(prefix="/businesses/{business_id}", tags=["Medical settings"])


class Preferences(Input):
    name: str = Field(min_length=2, max_length=160)
    address: str = Field(max_length=400)
    mobile: str = Field(max_length=30)
    gstin: str = Field(max_length=25)
    drug_licence_number: str = Field(max_length=80)
    fssai: str = Field(default="", max_length=40)
    payment_methods: list[Payment] = Field(min_length=1, max_length=3)
    receipt_size: Literal["58 mm", "80 mm", "A4"]
    receipt_header: str = Field(max_length=120)
    receipt_footer: str = Field(max_length=160)
    expiry_notifications: bool
    auto_sync: bool = True
    workshop_mode: GarageMode | None = Field(default=None, exclude_if=lambda value: value is None)
    working_hours: str | None = Field(default=None, max_length=120, exclude_if=lambda value: value is None)

    @field_validator("payment_methods")
    @classmethod
    def unique_methods(cls, value):
        if len(set(value)) != len(value):
            raise ValueError("Payment methods must be distinct")
        return value


@router.get("/medical-settings")
async def read_settings(branch_id: UUID, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    branch = await sales_access(context, actor, branch_id, "branches.view")
    row = await context[0].get(BusinessSettings, 1)
    source = row.settings if row else {}
    return {"name": context[2].name, "address": branch.address, "mobile": source.get("mobile") or "",
            "gstin": source.get("gstin") or "", "drug_licence_number": source.get("drug_licence_number") or "",
            "payment_methods": ["CASH", "UPI", "CARD"], "receipt_size": "80 mm", "receipt_header": "",
            "receipt_footer": "", "expiry_notifications": True, "auto_sync": True, "fssai": "",
            **({"workshop_mode": "both", "working_hours": ""} if context[2].category_code == "garage" else {}),
            **source.get(retail_settings_key(context[2].category_code), {}),
            "editable": bool(context[1].owner)}


@router.put("/medical-settings")
async def save_settings(branch_id: UUID, data: Preferences, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    await sales_access(context, actor, branch_id, "branches.view")
    db, member, business = context
    if not member.owner:
        raise HTTPException(403, "Only the business owner can change shop settings")
    row = await db.get(BusinessSettings, 1, with_for_update=True)
    row.settings = {**row.settings, retail_settings_key(business.category_code): data.model_dump()}
    await db.commit()
    return {**data.model_dump(), "editable": True}
