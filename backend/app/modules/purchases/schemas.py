from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID

from pydantic import EmailStr, Field, model_validator

from app.modules.auth.schemas import Input
from app.modules.inventory.schemas import UNDATED_STOCK, today_india


class SupplierInput(Input):
    name: str = Field(min_length=2, max_length=160)
    contact_name: str | None = Field(default=None, max_length=120)
    mobile: str | None = Field(default=None, pattern=r"^\+[1-9][0-9]{7,14}$")
    email: EmailStr | None = None
    gstin: str | None = Field(default=None, pattern=r"^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][A-Z0-9]Z[A-Z0-9]$")
    drug_licence_number: str | None = Field(default=None, max_length=80)
    address: str | None = Field(default=None, max_length=400)


class LineInput(Input):
    product_id: UUID
    batch_number: str = Field(min_length=1, max_length=64)
    expiry_date: date | None = None
    manufacture_date: date | None = None
    quantity: int = Field(gt=0, le=999_999)
    weighed: bool = Field(default=False, exclude_if=lambda value: not value)
    free_quantity: int = Field(default=0, ge=0, le=999_999)
    unit: str | None = Field(default=None, min_length=1, max_length=48)
    purchase_rate: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    mrp_per_base_unit: Decimal = Field(ge=0, max_digits=12, decimal_places=2)
    discount_amount: Decimal = Field(default=Decimal("0"), ge=0, max_digits=14, decimal_places=2)
    tax_amount: Decimal = Field(default=Decimal("0"), ge=0, max_digits=14, decimal_places=2)

    def subtotal(self):
        return (self.purchase_rate * self.quantity / (1000 if self.weighed else 1)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP)

    @model_validator(mode="after")
    def validate_line(self):
        if not self.batch_number.strip():
            raise ValueError("Enter the batch number")
        if self.manufacture_date and (
            self.manufacture_date > today_india() or self.manufacture_date >= (self.expiry_date or UNDATED_STOCK)
        ):
            raise ValueError("Invalid manufacturing date")
        if self.weighed and self.unit:
            raise ValueError("Use weight or a configured pack, not both")
        if self.discount_amount > self.subtotal():
            raise ValueError("Discount cannot exceed the line subtotal")
        return self


class PurchaseInput(Input):
    branch_id: UUID
    supplier_id: UUID
    invoice_number: str = Field(min_length=1, max_length=64)
    invoice_date: date
    total: Decimal = Field(ge=0, max_digits=14, decimal_places=2)
    notes: str = Field(default="", max_length=500, exclude_if=lambda value: not value)
    items: list[LineInput] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def validate_invoice(self):
        if not self.invoice_number.strip() or self.invoice_date > today_india():
            raise ValueError("Enter an invoice number and an invoice date that has already occurred")
        if any(item.expiry_date and item.expiry_date < self.invoice_date for item in self.items):
            raise ValueError("Batch expiry cannot predate the invoice")
        keys = {(item.product_id, item.batch_number.strip().casefold(), item.expiry_date or UNDATED_STOCK) for item in self.items}
        if len(keys) != len(self.items):
            raise ValueError("Combine entries for the same product and batch")
        expected = sum(item.subtotal() - item.discount_amount + item.tax_amount for item in self.items)
        if self.total != expected:
            raise ValueError("Invoice total must match the items, discounts and recorded taxes")
        return self
