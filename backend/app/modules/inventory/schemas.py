from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import Field, model_validator

from app.modules.auth.schemas import Input

# Existing tenant databases use expiry in a non-null unique key. Keep one
# canonical stored date for undated stock and expose it as null over the API.
UNDATED_STOCK = date.max


def today_india():
    return datetime.now(ZoneInfo("Asia/Kolkata")).date()


class BatchInput(Input):
    branch_id: UUID
    product_id: UUID
    batch_number: str = Field(min_length=1, max_length=64)
    expiry_date: date | None = None
    manufacture_date: date | None = None
    purchase_price: Decimal = Field(ge=0, max_digits=14, decimal_places=2)
    mrp: Decimal = Field(ge=0, max_digits=14, decimal_places=2)
    retail_price: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)
    wholesale_price: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)
    opening_base_units: int = Field(default=0, ge=0, le=999_999_999)

    @model_validator(mode="after")
    def valid_dates_and_prices(self):
        if not self.batch_number.strip():
            raise ValueError("Enter the batch number")
        if self.manufacture_date and (self.manufacture_date > today_india() or
                                      self.manufacture_date >= (self.expiry_date or UNDATED_STOCK)):
            raise ValueError("Manufacturing date must precede expiry and cannot be in the future")
        if self.retail_price is not None and self.retail_price > self.mrp:
            raise ValueError("Retail price cannot exceed the entered maximum retail price")
        return self


class UnitInput(Input):
    label: str = Field(min_length=1, max_length=48)
    base_units: int = Field(ge=1, le=1_000_000)


class RuleInput(Input):
    branch_id: UUID
    product_id: UUID
    reorder_point: int = Field(ge=0, le=999_999_999)


class ReservationInput(Input):
    branch_id: UUID
    reserved_base_units: int = Field(ge=0, le=999_999_999)


class Adjustment(Input):
    branch_id: UUID
    operation: Literal["COUNT_CORRECTION", "DAMAGED", "EXPIRED", "SUPPLIER_RETURN"]
    quantity_delta: int = Field(ge=-999_999_999, le=999_999_999)
    unit: str | None = Field(default=None, min_length=1, max_length=48)
    reason: str = Field(min_length=4, max_length=300)

    @model_validator(mode="after")
    def adjustment_direction(self):
        if not self.quantity_delta or (self.operation != "COUNT_CORRECTION" and self.quantity_delta > 0):
            raise ValueError("Damage and expiry adjustments must remove stock")
        return self
