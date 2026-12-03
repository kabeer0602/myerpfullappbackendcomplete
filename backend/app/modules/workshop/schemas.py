from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, field_validator

from app.modules.auth.schemas import Input

VehicleType = Literal["bike", "car"]
GarageMode = Literal["bike", "car", "both"]
JobStatus = Literal["OPEN", "IN_PROGRESS", "READY", "COMPLETED", "CANCELLED"]
PartCategory = Literal["services", "engine", "brakes", "chain", "electrical", "filters", "tyres", "oils", "batteries", "accessories", "other"]
Mobile = Annotated[str, Field(pattern=r"^\+?[0-9]{7,15}$")]


def is_service(product):
    return product.identity.get("garage_category") == "services"


class Vehicle(Input):
    type: VehicleType
    number: str = Field(default="", max_length=24)
    model: str = Field(default="", max_length=100)

    @field_validator("number")
    @classmethod
    def normalize_number(cls, value):
        return " ".join(value.upper().split())


class JobInput(Input):
    branch_id: UUID
    title: str = Field(min_length=2, max_length=160)
    customer: str = Field(min_length=2, max_length=120)
    customer_mobile: Mobile | None = None
    vehicle: Vehicle
    scheduled_on: date
    next_service_on: date | None = None
    notes: str = Field(default="", max_length=500)

    @field_validator("title", "customer")
    @classmethod
    def normalize_required(cls, value):
        if len(value.strip()) < 2:
            raise ValueError("Enter a name")
        return value.strip()

    @field_validator("vehicle")
    @classmethod
    def require_registration(cls, value):
        if not value.number:
            raise ValueError("Enter the vehicle registration number")
        return value


class StatusInput(Input):
    status: Literal["OPEN", "IN_PROGRESS", "READY", "CANCELLED"]
