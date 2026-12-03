from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

StockUnit = Literal["kg", "l", "pcs", "tray", "bag", "pack", "bottle", "pouch", "box", "set"]
FRACTIONAL_UNITS = ("kg", "l")
MONEY = Decimal("0.01")


def stock_unit(product):
    return product.identity.get("stock_unit") or "unit"


def price_basis(unit):
    return 1000 if unit in FRACTIONAL_UNITS else 1


def stock_amount(rate, base_units, unit):
    return (rate * base_units / price_basis(unit)).quantize(MONEY, rounding=ROUND_HALF_UP)


def freshness_days(category):
    return 3 if category == "meat" else 30
