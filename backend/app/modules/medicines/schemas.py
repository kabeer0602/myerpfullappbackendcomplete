from base64 import b64decode
from binascii import Error as Base64Error
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, Field, field_validator, model_validator

from app.modules.auth.schemas import Input
from app.modules.inventory.measurements import StockUnit
from app.modules.workshop.schemas import GarageMode, PartCategory


def validate_photo(value: str) -> str:
    prefix = "data:image/jpeg;base64,"
    if value.startswith(prefix):
        try:
            photo = b64decode(value[len(prefix):], validate=True)
        except Base64Error:
            photo = b""
        if photo.startswith(b"\xff\xd8\xff") and photo.endswith(b"\xff\xd9"):
            return value
    raise ValueError("Use a JPEG product photo")


ProductPhoto = Annotated[str, Field(max_length=140_000), AfterValidator(validate_photo)]


class Identity(Input):
    name: str = Field(min_length=2, max_length=160)
    brand: str | None = Field(default=None, max_length=120)
    generic_name: str | None = Field(default=None, max_length=160)
    composition: str | None = Field(default=None, max_length=280)
    strength: str | None = Field(default=None, max_length=80)
    dosage_form: str | None = Field(default=None, max_length=80)
    manufacturer: str | None = Field(default=None, max_length=120)
    pack_size: str | None = Field(default=None, max_length=80)
    barcode: str | None = Field(default=None, pattern=r"^[0-9]{8,14}$")
    aliases: list[str] = Field(default_factory=list, max_length=8)
    description: str | None = Field(default=None, max_length=600)
    item_type: Literal["medicine", "medical_supply"] = "medicine"
    shop_category: Literal["pain-relief", "antibiotic", "allergy", "gastric", "other"] | None = None
    stock_unit: StockUnit | None = Field(default=None, exclude_if=lambda value: value is None)
    meat_category: Literal["chicken", "mutton", "fish", "eggs", "marinated", "other"] | None = Field(
        default=None, exclude_if=lambda value: value is None)
    grocery_category: Literal["staples", "oils-ghee", "snacks", "dairy", "beverages", "household", "other"] | None = Field(
        default=None, exclude_if=lambda value: value is None)
    garage_category: PartCategory | None = Field(default=None, exclude_if=lambda value: value is None)
    vehicle_type: GarageMode | None = Field(default=None, exclude_if=lambda value: value is None)
    service_rate: Decimal | None = Field(default=None, ge=0, max_digits=12, decimal_places=2, exclude_if=lambda value: value is None)
    critical_stock: bool | None = Field(default=None, exclude_if=lambda value: value is None)
    reference_mrp: Decimal | None = Field(default=None, ge=0, max_digits=10, decimal_places=2)
    image: ProductPhoto | None = None

    @field_validator("*", mode="before")
    @classmethod
    def strip_values(cls, value):
        if isinstance(value, str):
            return value.strip()
        if isinstance(value, list):
            return [alias.strip() if isinstance(alias, str) else alias for alias in value]
        return value

    @model_validator(mode="after")
    def valid_identity(self):
        if not any(character.isalnum() for character in self.name):
            raise ValueError("Enter a product name")
        if any(not alias or len(alias) > 100 for alias in self.aliases):
            raise ValueError("Aliases must have between 1 and 100 characters")
        if self.garage_category == "services" and self.service_rate is None:
            raise ValueError("Enter a service rate")
        return self


class ProductInput(Input):
    branch_id: UUID
    identity: Identity | None = None
    master_medicine_id: UUID | None = None
    private: bool = False

    @model_validator(mode="after")
    def single_source(self):
        if (self.identity is None) == (self.master_medicine_id is None):
            raise ValueError("Choose a catalogue product or enter its identity")
        if self.private and self.master_medicine_id:
            raise ValueError("Private products use manually entered identity")
        return self


class ProductPhotoInput(Input):
    branch_id: UUID
    image: ProductPhoto


class ProductEdit(Input):
    branch_id: UUID
    identity: Identity


class SourceInput(Input):
    name: str = Field(min_length=2, max_length=120)
    reference: str = Field(min_length=4, max_length=500)
    permission_reference: str = Field(min_length=4, max_length=500)


class Review(Input):
    decision: Literal["VERIFIED", "DUPLICATE", "REJECTED", "CORRECTION_REQUIRED"]
    evidence: str = Field(min_length=8, max_length=500)
    source_id: UUID | None = None
    master_medicine_id: UUID | None = None
    identity: Identity | None = None

    @model_validator(mode="after")
    def publication_requirements(self):
        if self.decision == "VERIFIED" and not self.source_id:
            raise ValueError("Choose a permissioned data source for publication")
        if (self.decision == "DUPLICATE") != bool(self.master_medicine_id):
            raise ValueError("Provide the existing master medicine for a duplicate decision")
        if self.identity is not None and self.decision not in ("VERIFIED", "DUPLICATE"):
            raise ValueError("Identity correction applies only to publication and duplicate review")
        return self
