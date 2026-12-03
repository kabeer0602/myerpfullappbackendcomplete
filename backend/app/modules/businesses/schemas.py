from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import EmailStr, Field, model_validator

from app.modules.auth.schemas import Input, Mobile

BusinessMode = Literal["RETAIL", "WHOLESALE", "BOTH"]


def financial_year():
    today = datetime.now(ZoneInfo("Asia/Kolkata"))
    return today.year if today.month >= 4 else today.year - 1


class BranchInput(Input):
    name: str = Field(min_length=2, max_length=120)
    code: str = Field(min_length=1, max_length=16, pattern=r"^[A-Z0-9_-]+$")
    address: str = Field(min_length=4, max_length=400)


class DraftBranch(Input):
    name: str = Field(default="", max_length=120)
    code: str = Field(default="", max_length=16)
    address: str = Field(default="", max_length=400)


class Registration(Input):
    name: str = Field(min_length=2, max_length=160)
    owner_name: str = Field(min_length=2, max_length=120)
    category_code: str = Field(min_length=1, max_length=32)
    business_type: BusinessMode
    mobile: Mobile
    email: EmailStr
    gstin: str | None = None
    pan: str | None = None
    drug_licence_number: str | None = Field(default=None, min_length=2, max_length=80)
    address: str = Field(min_length=4, max_length=400)
    state: str = Field(min_length=2, max_length=90)
    city: str = Field(min_length=2, max_length=90)
    pin: str = Field(pattern=r"^[1-9][0-9]{5}$")
    financial_year: int = Field(default_factory=financial_year, ge=2000, le=2100)
    invoice_prefix: str = Field(default="INV", min_length=1, max_length=16, pattern=r"^[A-Z0-9_-]+$")
    currency: Literal["INR"] = "INR"
    language: Literal["en", "hi"] = "en"
    first_branch: BranchInput
    additional_branches: list[BranchInput] = Field(default_factory=list, max_length=19)

    @model_validator(mode="after")
    def unique_branch_codes(self):
        branches = [self.first_branch, *self.additional_branches]
        if len({branch.code for branch in branches}) != len(branches):
            raise ValueError("Enter a different code for each branch")
        return self


class Draft(Input):
    name: str | None = Field(default=None, max_length=160)
    owner_name: str | None = Field(default=None, max_length=120)
    category_code: str | None = Field(default=None, max_length=32)
    business_type: BusinessMode | None = None
    mobile: str | None = Field(default=None, max_length=16)
    email: str | None = Field(default=None, max_length=254)
    gstin: str | None = None
    pan: str | None = None
    drug_licence_number: str | None = Field(default=None, max_length=80)
    address: str | None = Field(default=None, max_length=400)
    state: str | None = Field(default=None, max_length=90)
    city: str | None = Field(default=None, max_length=90)
    pin: str | None = Field(default=None, max_length=6)
    financial_year: int | None = Field(default=None, ge=2000, le=2100)
    invoice_prefix: str | None = Field(default=None, max_length=16)
    currency: Literal["INR"] | None = None
    language: Literal["en", "hi"] | None = None
    first_branch: DraftBranch | None = None
    additional_branches: list[DraftBranch] | None = Field(default=None, max_length=19)


class CategoryInput(Input):
    name: str = Field(min_length=2, max_length=120)
    name_hi: str = Field(min_length=2, max_length=120)
    active: bool = True


class ModeUpdate(Input):
    business_type: BusinessMode
