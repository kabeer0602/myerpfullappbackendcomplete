import math
import os
import platform
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

from cryptography.fernet import Fernet
from sqlalchemy import create_engine, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

from app.database.platform import PlatformAdmin, TenantRegistry, User
from app.database.runtime import tenant_dsn
from app.database.tenant import AccountingEntry, InvoiceSequence, OutboxEvent
from app.modules.auth.totp import code
from app.modules.inventory.schemas import today_india
from app.workers import contributions, provision
from test_auth import PASSWORD, PREFIX, create_user, get, post


def test_category_signup_provisions_three_isolated_branches(mysql_app):
    client, mailbox, config, _ = mysql_app
    categories = {item["code"]: item["workspace"] for item in get(client, "/business-categories").json()}
    assert {"pharmacy", "restaurant", "meat", "grocery", "garage", "other"} <= set(categories)
    assert categories["pharmacy"]["drug_licence_required"] is True
    assert categories["garage"]["expiry_required"] is False
    _, owner = create_user(client, mailbox, business_name="West End Garage", category_code="garage")
    _, staff = create_user(client, mailbox, email="staff@example.com", mobile="+916000013143")
    [draft] = get(client, "/businesses", owner).json()
    assert (draft["name"], draft["status"], draft["workspace"]["key"]) == ("West End Garage", "DRAFT", "garage")
    path = f"/businesses/{draft['id']}"
    registration = dict(business_type="RETAIL", address="Test garage address", state="Madhya Pradesh", city="Indore", pin="452001",
                        first_branch={"name": "Main counter", "code": "MAIN", "address": "Test garage address"},
                        additional_branches=[{"name": "East shop", "code": "EAST", "address": "East test address"},
                                             {"name": "South shop", "code": "SOUTH", "address": "South test address"}])
    assert client.patch(PREFIX + path, json=registration, headers=owner).status_code == 200
    duplicate = {**registration, "additional_branches": [registration["first_branch"]]}
    assert client.patch(PREFIX + path, json=duplicate, headers=owner).status_code == 200
    assert client.post(PREFIX + path + "/activate", headers=owner).status_code == 422
    assert client.patch(PREFIX + path, json=registration, headers=owner).status_code == 200
    assert client.post(PREFIX + path + "/activate", headers=owner).status_code == 202
    assert provision.provision(config, draft["id"]) is True
    assert provision.provision(config, draft["id"]) is True
    branches = {row["code"]: row["id"] for row in get(client, path + "/branches", owner).json()}
    assert set(branches) == {"MAIN", "EAST", "SOUTH"}
    east, south = branches["EAST"], branches["SOUTH"]

    def create(suffix, payload):
        result = client.post(PREFIX + path + suffix, headers={**owner, "Idempotency-Key": str(uuid4())}, json=payload)
        assert result.status_code == 201, result.text
        return result.json()

    product = create("/products", {"branch_id": east, "identity": {"name": "Brake pads"}})
    assert product["contribution_status"] is None
    item = create("/batches", {"branch_id": east, "product_id": product["id"], "batch_number": "STOCK",
                               "opening_base_units": 3, "purchase_price": "90.00", "mrp": "120.00"})
    assert item["expiry_date"] is None
    supplier = create(f"/suppliers?branch_id={east}", {"name": "Workshop Supplier"})
    invoice = create("/purchases", {"branch_id": east, "supplier_id": supplier["id"], "invoice_number": "PO-10",
                                     "invoice_date": today_india().isoformat(), "total": "30.00", "items": [{
                                         "product_id": product["id"], "batch_number": "PO-10", "quantity": 1,
                                         "purchase_rate": "30.00", "mrp_per_base_unit": "40.00",
                                     }]})
    detail = get(client, path + f"/purchases/{invoice['id']}?branch_id={east}", owner).json()
    assert detail["items"][0]["expiry_date"] is None
    assert get(client, path + f"/branches/{east}/overview", owner).json() == {
        "stock_items": 1, "expiring_lots": 0, "purchase_invoices": 1,
    }
    assert get(client, path + f"/branches/{south}/overview", owner).json()["stock_items"] == 0
    assert client.put(PREFIX + path + "/staff", headers=owner, json={
        "email": "staff@example.com", "role": "cashier", "branch_ids": [south],
    }).status_code == 200
    assert get(client, path + f"/branches/{east}/overview", staff).status_code == 404
    assert get(client, path + f"/branches/{south}/overview", staff).json() == {"stock_items": 0, "expiring_lots": 0}
    with Session(provision.engine(config.platform_dsn.get_secret_value(), config)) as db:
        registry = db.get(TenantRegistry, draft["id"])
    with Session(provision.engine(tenant_dsn(registry, config, driver="pymysql"), config)) as db:
        assert set(db.scalars(select(InvoiceSequence.branch_id))) == set(branches.values())
        assert db.scalars(select(OutboxEvent)).first() is None


def register(client, headers, name, mode, category="pharmacy"):
    value = {
        "name": name, "owner_name": "Alice Patel", "category_code": category,
        "business_type": mode, "mobile": "+916000013141", "email": "business@example.com",
        "drug_licence_number": "TEST-ONLY", "address": "Test address", "state": "Madhya Pradesh",
        "city": "Indore", "pin": "452001", "first_branch": {"name": "Main", "code": "MAIN", "address": "Test address"},
    }
    response = client.post(PREFIX + "/businesses", json=value, headers=headers)
    assert response.status_code == 201, response.text
    business_id = response.json()["id"]
    response = client.post(f"{PREFIX}/businesses/{business_id}/activate", headers=headers)
    assert response.status_code == 202, response.text
    return business_id


def test_workshop_job_bills_service_and_parts_for_the_correct_vehicle(mysql_app):
    client, mailbox, config, _ = mysql_app
    _, owner = create_user(client, mailbox)
    shop = register(client, owner, "Bike and Car Garage", "RETAIL", "garage")
    assert provision.provision(config, shop)
    path = f"/businesses/{shop}"
    branch = get(client, path + "/branches", owner).json()[0]["id"]
    params = f"?branch_id={branch}"
    today = today_india().isoformat()

    def request(method, route, payload=None, code=201):
        response = client.request(method, PREFIX + path + route, json=payload,
                                  headers={**owner, "Idempotency-Key": str(uuid4())})
        assert response.status_code == code, response.text
        return response.json()

    service = request("POST", "/products", {"branch_id": branch, "private": True, "identity": {
        "name": "General Service", "garage_category": "services", "vehicle_type": "both", "service_rate": "450.00",
    }})
    part = request("POST", "/products", {"branch_id": branch, "private": True, "identity": {
        "name": "Bike Chain Set", "garage_category": "chain", "vehicle_type": "bike", "stock_unit": "set",
    }})
    request("POST", "/batches", {"branch_id": branch, "product_id": service["id"], "batch_number": "INVALID",
                                "purchase_price": "0", "mrp": "450"}, code=422)
    batch = request("POST", "/batches", {"branch_id": branch, "product_id": part["id"], "batch_number": "CHAIN",
                                        "opening_base_units": 5, "purchase_price": "220", "mrp": "300"})
    bike = {"type": "bike", "number": "MP09 AB 4321", "model": "City Motorcycle"}
    car = {"type": "car", "number": "MP09 CD 2861", "model": "Compact Hatchback"}
    for vehicle in (bike, car):
        job = request("POST", "/workshop/jobs", {"branch_id": branch, "title": "General Service", "customer": "Rohit Verma",
                                                "vehicle": vehicle, "scheduled_on": today, "next_service_on": today})
        route = f"/workshop/jobs/{job['id']}" + params
        assert request("PATCH", route, {"status": "READY"}, code=200)["status"] == "READY"
        jobs = request("GET", "/workshop/jobs" + params + "&vehicle_type=" + vehicle["type"] + "&tab=pickup", code=200)
        assert jobs["pickup"] == 1 and jobs["items"][0]["id"] == job["id"]
        cart = {"branch_id": branch, "vehicle_type": vehicle["type"], "workshop_job_id": job["id"],
                "items": [{"product_id": service["id"], "quantity": 1}, {"product_id": part["id"], "quantity": 1}]}
        if vehicle["type"] == "car":
            request("POST", "/sales/quote", cart, code=422)
            cart["items"].pop()
        quote = request("POST", "/sales/quote", cart, code=200)
        data = {**cart, "quote_id": quote["quote_id"], "payment_method": "UPI"}
        bill = request("POST", "/sales", data)
        assert bill["vehicle"] == vehicle and bill["customer"] == "Rohit Verma"
        assert any(line["stock_unit"] == "job" for line in bill["items"])
        assert request("GET", route, code=200)["bill_id"] == bill["id"]
        request("POST", "/sales", data, code=409)
        history = request("GET", "/sales" + params + f"&vehicle_type={vehicle['type']}&q={vehicle['number'].replace(' ', '')}", code=200)
        assert history["items"][0]["id"] == bill["id"]
        report = request("GET", "/sales-report" + params + "&vehicle_type=" + vehicle["type"], code=200)
        assert report["total"] == ("750.00" if vehicle["type"] == "bike" else "450.00")
        assert report["service_jobs"] == 1
    parts = request("GET", "/batches" + params, code=200)
    assert parts[0]["id"] == batch["id"] and parts[0]["base_units"] == 4
    assert request("GET", "/inventory/summary" + params, code=200)["products"] == 1
    assert len(request("GET", "/products" + params + "&medical=true&vehicle_type=car&include_services=true&stock_filter=available", code=200)) == 1


def test_grocery_pack_and_volume_stock_flow(mysql_app):
    client, mailbox, config, _ = mysql_app
    _, owner = create_user(client, mailbox)
    shop = register(client, owner, "Corner Grocery", "RETAIL", "grocery")
    assert provision.provision(config, shop)
    path = f"/businesses/{shop}"
    branch = get(client, path + "/branches", owner).json()[0]["id"]
    query = f"?branch_id={branch}"
    today = today_india()

    def request(method, endpoint, payload=None, code=201):
        response = client.request(method, PREFIX + path + endpoint, json=payload,
                                  headers={**owner, "Idempotency-Key": str(uuid4())})
        assert response.status_code == code, response.text
        return response.json()

    oil = request("POST", "/products", {"branch_id": branch, "private": True, "identity": {
        "name": "Cooking Oil", "stock_unit": "l", "grocery_category": "oils-ghee", "barcode": "8901234567890",
    }})["id"]
    flour = request("POST", "/products", {"branch_id": branch, "private": True, "identity": {
        "name": "Whole Wheat Flour 10 kg", "stock_unit": "bag", "grocery_category": "staples", "pack_size": "10 kg",
    }})["id"]
    [oil_product] = request("GET", "/products" + query + "&medical=true&category=oils-ghee&q=8901234567890", code=200)
    assert (oil_product["id"], oil_product["stock_unit"]) == (oil, "l")
    supplier = request("POST", "/suppliers" + query, {"name": "Grocery Wholesale"})
    purchase = request("POST", "/purchases", {
        "branch_id": branch, "supplier_id": supplier["id"], "invoice_number": "GR-01", "invoice_date": str(today),
        "total": "644.00", "items": [
            {"product_id": oil, "batch_number": "OIL", "expiry_date": str(today + timedelta(days=12)), "quantity": 2000,
             "weighed": True, "purchase_rate": "42.00", "mrp_per_base_unit": "59.90"},
            {"product_id": flour, "batch_number": "FLOUR", "quantity": 2, "purchase_rate": "280.00", "mrp_per_base_unit": "315.00"},
        ],
    })
    invoice = request("GET", "/purchases/" + purchase["id"] + query, code=200)
    assert {line["stock_unit"]: (line["base_units"], line["expiry_date"]) for line in invoice["items"]} == {
        "l": (2000, str(today + timedelta(days=12))), "bag": (2, None),
    }
    summary = request("GET", "/inventory/summary" + query, code=200)
    assert summary["expiring_products"] == 1 and Decimal(summary["value"]) == Decimal("749.80")
    [batch] = request("GET", "/batches" + query + f"&product_id={oil}", code=200)
    request("PUT", f"/batches/{batch['id']}/reservation", {"branch_id": branch, "reserved_base_units": 500}, code=200)
    cart = {"branch_id": branch, "items": [{"product_id": oil, "quantity": 375}, {"product_id": flour, "quantity": 1}]}
    quote = request("POST", "/sales/quote", cart, code=200)
    assert quote["total"] == "337.46"
    sale = request("POST", "/sales", {**cart, "quote_id": quote["quote_id"], "payment_method": "CASH"})
    report = request("GET", "/sales-report" + query, code=200)
    assert report["quantity_totals"] == {"l": 375, "bag": 1}
    assert report["profit"] == "41.71"
    assert Decimal(report["categories"]["Oils & Ghee"]) == Decimal("22.46")
    request("POST", f"/sales/{sale['id']}/refund" + query, code=200)
    [restored] = request("GET", "/batches" + query + f"&product_id={oil}", code=200)
    assert (restored["base_units"], restored["reserved_base_units"]) == (2000, 500)


def test_meat_weighted_purchases_reservations_and_checkout(mysql_app):
    client, mailbox, config, _ = mysql_app
    _, owner = create_user(client, mailbox)
    shop = register(client, owner, "Meat shop", "RETAIL", "meat")
    assert provision.provision(config, shop)
    path = f"/businesses/{shop}"
    branch = get(client, path + "/branches", owner).json()[0]["id"]
    query = f"?branch_id={branch}"
    today = today_india()

    def request(method, endpoint, payload=None, expected=201):
        response = client.request(method, PREFIX + path + endpoint, json=payload, headers={
            **owner, "Idempotency-Key": str(uuid4()),
        })
        assert response.status_code == expected, response.text
        return response.json()

    chicken = request("POST", "/products", {"branch_id": branch, "private": True, "identity": {
        "name": "Chicken Breast", "stock_unit": "kg", "meat_category": "chicken", "critical_stock": True,
    }})
    eggs = request("POST", "/products", {"branch_id": branch, "private": True, "identity": {
        "name": "Eggs", "stock_unit": "tray", "meat_category": "eggs",
    }})
    assert request("GET", "/products" + query + "&medical=true&category=chicken", expected=200)[0]["id"] == chicken["id"]
    supplier = request("POST", "/suppliers" + query, {"name": "Fresh Meat Supplier"})
    draft = request("POST", "/purchases?pending=true", {
        "branch_id": branch, "supplier_id": supplier["id"], "invoice_number": "FRESH-01", "invoice_date": str(today),
        "total": "520.01", "items": [
            {"product_id": chicken["id"], "batch_number": "CH-01", "expiry_date": str(today + timedelta(days=2)),
             "quantity": 2000, "weighed": True, "purchase_rate": "180.005", "mrp_per_base_unit": "259.99"},
            {"product_id": eggs["id"], "batch_number": "EG-01", "expiry_date": str(today + timedelta(days=9)),
             "quantity": 2, "purchase_rate": "80.00", "mrp_per_base_unit": "100.00"},
        ],
    }, expected=422)
    assert draft["detail"]
    order = request("POST", "/purchases?pending=true", {
        "branch_id": branch, "supplier_id": supplier["id"], "invoice_number": "FRESH-01", "invoice_date": str(today),
        "total": "520.00", "items": [
            {"product_id": chicken["id"], "batch_number": "CH-01", "expiry_date": str(today + timedelta(days=2)),
             "quantity": 2000, "weighed": True, "purchase_rate": "180.00", "mrp_per_base_unit": "259.99"},
            {"product_id": eggs["id"], "batch_number": "EG-01", "expiry_date": str(today + timedelta(days=9)),
             "quantity": 2, "purchase_rate": "80.00", "mrp_per_base_unit": "100.00"},
        ],
    })
    assert order["status"] == "PENDING"
    request("POST", f"/purchases/{order['id']}/receive" + query)
    stock = request("GET", "/inventory/summary" + query, expected=200)
    assert stock["expiring_products"] == 1 and stock["critical"] == 1 and stock["urgent"] == 1
    assert Decimal(stock["value"]) == Decimal("719.98")
    batch = request("GET", "/batches" + query + f"&product_id={chicken['id']}", expected=200)[0]
    reservation = f"/batches/{batch['id']}/reservation"
    request("PUT", reservation, {"branch_id": branch, "reserved_base_units": 1500}, expected=200)
    request("PUT", reservation, {"branch_id": branch, "reserved_base_units": 2001}, expected=409)
    cart = {"branch_id": branch, "items": [{"product_id": chicken["id"], "quantity": 501}]}
    request("POST", "/sales/quote", cart, expected=409)
    cart["items"] = [{"product_id": chicken["id"], "quantity": 375}, {"product_id": eggs["id"], "quantity": 1}]
    quote = request("POST", "/sales/quote", cart, expected=200)
    assert quote["total"] == "197.50"
    sale = request("POST", "/sales", {**cart, "quote_id": quote["quote_id"], "payment_method": "CASH",
                                     "customer": "Counter Customer", "customer_mobile": "+919876543210"})
    assert sale["items"][0]["stock_unit"] == "kg"
    sales = request("GET", "/sales" + query + "&q=98765", expected=200)
    assert sales["items"][0]["id"] == sale["id"]
    report = request("GET", "/sales-report" + query, expected=200)
    assert report["quantity_totals"] == {"kg": 375, "tray": 1}
    assert report["items_sold"] == 2
    assert report["profit"] == "50.00"
    assert Decimal(report["categories"]["Chicken"]) == Decimal("97.50")
    request("POST", f"/sales/{sale['id']}/refund" + query, expected=200)
    batch = request("GET", "/batches" + query + f"&product_id={chicken['id']}", expected=200)[0]
    assert (batch["base_units"], batch["reserved_base_units"]) == (1625, 1500)
    settings = request("GET", "/medical-settings" + query, expected=200)
    settings.pop("editable")
    assert request("PUT", "/medical-settings" + query, {**settings, "fssai": "TEST"}, expected=200)["fssai"] == "TEST"


def test_medical_checkout_inventory_and_purchase_register(mysql_app):
    client, mailbox, config, _ = mysql_app
    _, owner = create_user(client, mailbox)
    pharmacy = register(client, owner, "Medical counter", "RETAIL")
    assert provision.provision(config, pharmacy)
    path = f"/businesses/{pharmacy}"
    branch = get(client, path + "/branches", owner).json()[0]["id"]
    query = f"?branch_id={branch}"
    today = today_india()

    def write(endpoint, payload=None, key=None, code=201):
        response = client.post(PREFIX + path + endpoint, headers={**owner, "Idempotency-Key": key or str(uuid4())}, json=payload)
        assert response.status_code == code, response.text
        return response.json()

    product = write("/products", {"branch_id": branch, "private": True,
                                 "identity": {"name": "Example 100 mg", "dosage_form": "Tablet", "shop_category": "other"}})
    product_id = product["id"]
    for name, units, days, price in (("EXP", 4, -1, "5.00"), ("FIRST", 3, 15, "10.00"), ("SECOND", 5, 35, "12.00")):
        write("/batches", {"branch_id": branch, "product_id": product_id, "batch_number": name,
                          "expiry_date": str(today + timedelta(days=days)), "opening_base_units": units,
                          "purchase_price": "4.00", "mrp": price})
    configured = client.put(PREFIX + path + "/products/" + product_id + "/units" + query,
                            headers=owner, json={"label": "strip", "base_units": 2})
    assert configured.status_code == 200, configured.text
    [in_stock] = get(client, path + "/products" + query + "&medical=true&stock_filter=available", owner).json()
    assert in_stock["stock"]["units"] == 8 and in_stock["batch"]["number"] == "FIRST"
    assert in_stock["units"] == [{"label": "strip", "base_units": 2, "available": 3}]
    packs = {"branch_id": branch, "items": [{"product_id": product_id, "quantity": 2, "unit": "strip"}]}
    pack_quote = write("/sales/quote", packs, code=200)
    assert pack_quote["items"][0]["quantity"] == 4 and pack_quote["total"] == "44.00"
    cart = {"branch_id": branch, "items": [{"product_id": product_id, "quantity": 4}], "discount_percent": "10"}
    quote = write("/sales/quote", cart, code=200)
    assert quote["total"] == "37.80"
    checkout = {**cart, "quote_id": quote["quote_id"], "payment_method": "UPI", "customer": "Test Customer"}
    key = str(uuid4())
    bill = write("/sales", checkout, key=key)
    assert write("/sales", checkout, key=key)["id"] == bill["id"]
    write("/sales", checkout, code=409)
    assert [(line["amount"], line["quantity"]) for line in sorted(bill["items"], key=lambda line: line["quantity"])] == [
        ("12.00", 1), ("30.00", 3),
    ]
    result = get(client, path + "/sales-report" + query + "&days=1", owner)
    assert result.status_code == 200, result.text
    report = result.json()
    assert report["total"] == "37.80" and report["profit"] == "21.80"
    assert report["payments"] == {"UPI": "37.80"} and report["top"][0]["amount"] == "37.80"
    assert get(client, path + "/sales" + query + "&q=test%20customer", owner).json()["bills"] == 1
    assert get(client, path + "/inventory/summary" + query, owner).json()["units"] == 4
    refund = "/sales/" + bill["id"] + "/refund" + query
    assert write(refund, code=200)["status"] == write(refund, code=200)["status"] == "REFUNDED"
    assert get(client, path + "/inventory/summary" + query, owner).json()["units"] == 8
    assert get(client, path + "/sales-report" + query, owner).json()["bills"] == 0

    settings = get(client, path + "/medical-settings" + query, owner).json()
    assert settings.pop("editable")
    settings["payment_methods"] = ["CASH"]
    assert client.put(PREFIX + path + "/medical-settings" + query, headers=owner, json=settings).status_code == 200
    write("/sales", checkout, code=422)
    supplier = write("/suppliers" + query, {"name": "Test distributor"})
    order = {"branch_id": branch, "supplier_id": supplier["id"], "invoice_date": str(today),
             "invoice_number": "MED-1", "total": "36.00", "items": [
                 {"product_id": product_id, "batch_number": "ORDER", "expiry_date": str(today + timedelta(days=60)),
                  "quantity": 6, "purchase_rate": "6.00", "mrp_per_base_unit": "9.00"}]}
    draft = write("/purchases?pending=true", order)
    assert draft["status"] == "PENDING"
    result = get(client, path + "/purchase-register" + query, owner)
    assert result.status_code == 200, result.text
    assert result.json()["pending_total"] == "36.00"
    assert get(client, path + "/inventory/summary" + query, owner).json()["units"] == 8
    received = "/purchases/" + draft["id"] + "/receive" + query
    assert write(received)["id"] == write(received)["id"] == draft["id"]
    assert get(client, path + "/inventory/summary" + query, owner).json()["units"] == 14
    assert get(client, path + "/purchase-register" + query, owner).json()["pending"] == 0

    last_cart = {**cart, "items": [{"product_id": product_id, "quantity": 14}]}
    last_quote = write("/sales/quote", last_cart, code=200)
    last_checkout = {**last_cart, "quote_id": last_quote["quote_id"], "payment_method": "CASH"}

    def compete(_):
        return client.post(PREFIX + path + "/sales", headers={**owner, "Idempotency-Key": str(uuid4())},
                           json=last_checkout).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(compete, range(2))) == [201, 409]
    assert get(client, path + "/inventory/summary" + query, owner).json()["units"] == 0
    [expired] = get(client, path + "/batches" + query + "&filter=expired", owner).json()
    assert expired["base_units"] == 4


def test_tenants_and_catalogue(mysql_app, monkeypatch):
    client, mailbox, config, root = mysql_app
    assert client.get("/health/ready").status_code == 200
    _, owner = create_user(client, mailbox)
    _, other = create_user(client, mailbox, "other@example.com", "+916000013142")
    first = register(client, owner, "First pharmacy", "BOTH")
    second = register(client, other, "Second pharmacy", "RETAIL")
    assert set(provision.pending_ids(config)) == {first, second}
    original_create = provision.create_database
    with monkeypatch.context() as patch:
        def interrupted(*args):
            original_create(*args)
            raise RuntimeError("Simulated interruption after DDL")
        patch.setattr(provision, "create_database", interrupted)
        assert provision.provision(config, first) is False
    assert get(client, "/businesses", owner).json()[0]["status"] == "FAILED"
    assert client.post(f"{PREFIX}/businesses/{first}/activate", headers=owner).status_code == 202
    assert provision.provision(config, first) is True
    assert provision.provision(config, first) is True
    assert provision.provision(config, second) is True
    first_path = f"/businesses/{first}"
    second_path = f"/businesses/{second}"
    first_branch = get(client, first_path + "/branches", owner)
    assert first_branch.status_code == 200, first_branch.text
    assert len(first_branch.json()) == 1
    first_id = first_branch.json()[0]["id"]
    second_id = get(client, second_path + "/branches", other).json()[0]["id"]
    assert get(client, first_path + "/branches", other).status_code == 404
    assert get(client, first_path + f"/products?branch_id={second_id}", owner).status_code == 404
    home = client.post(PREFIX + first_path + "/branches", headers=owner, json={
        "name": "Warehouse", "code": "WAREHOUSE", "address": "Other test address",
    })
    assert home.status_code == 201, home.text
    warehouse_id = home.json()["id"]
    member = client.put(PREFIX + first_path + "/staff", headers=owner, json={
        "email": "other@example.com", "role": "cashier", "branch_ids": [warehouse_id],
    })
    assert member.status_code == 200, member.text
    assert [branch["id"] for branch in get(client, first_path + "/branches", other).json()] == [warehouse_id]
    assert get(client, first_path + f"/products?branch_id={first_id}", other).status_code == 404
    assert get(client, first_path + "/staff", other).status_code == 403
    assert len(get(client, first_path + "/staff", owner).json()) == 1
    assert client.delete(PREFIX + first_path + "/staff/" + member.json()["id"], headers=owner).status_code == 204
    assert get(client, first_path + "/branches", other).status_code == 404

    platform_admin = create_engine(root.set(database=provision.sync_dsn(config.platform_dsn.get_secret_value()).database),
                                   poolclass=NullPool, hide_parameters=True)
    with Session(platform_admin) as db:
        registry_a, registry_b = db.get(TenantRegistry, first), db.get(TenantRegistry, second)
        assert registry_a.database_name != registry_b.database_name
        assert registry_a.revision == "tenant_0004"
        tenant_engine = provision.engine(tenant_dsn(registry_a, config, driver="pymysql"), config)
        with tenant_engine.connect() as direct:
            try:
                direct.execute(text(f"SELECT id FROM `{registry_b.database_name}`.branches"))
            except DBAPIError as error:
                assert error.orig.args[0] in (1044, 1142)
            else:
                raise AssertionError("Tenant database grant crossed tenant boundaries")
        user = db.scalar(select(User).where(User.email == "alice@example.com"))
        totp_secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
        cipher = Fernet(config.tenant_key.get_secret_value().encode())
        db.add(PlatformAdmin(user_id=user.id, totp_credential=cipher.encrypt(totp_secret.encode()).decode()))
        db.commit()

    assert get(client, "/admin/summary", other).status_code == 403
    assert get(client, "/admin/summary", owner).status_code == 403
    credentials = {"identifier": "alice@example.com", "password": PASSWORD,
                   "code": code(totp_secret, int(time.time()) // 30)}
    sign_in = post(client, "/admin/login", **credentials)
    assert sign_in.status_code == 200, sign_in.text
    assert post(client, "/admin/login", **credentials).status_code == 401
    administrator = {"Authorization": "Bearer " + sign_in.json()["access_token"]}
    identity = {"name": "Test Fixture", "composition": "Fixture ingredient", "strength": "Fixture strength",
                "dosage_form": "Fixture form", "manufacturer": "Fixture manufacturer", "pack_size": "Fixture pack"}
    product_headers = {**owner, "Idempotency-Key": str(uuid4())}
    data = {"branch_id": first_id, "identity": identity}
    product = client.post(PREFIX + first_path + "/products", headers=product_headers, json=data)
    assert product.status_code == 201, product.text
    repeated = client.post(PREFIX + first_path + "/products", headers=product_headers, json=data)
    assert repeated.json()["id"] == product.json()["id"]
    conflict = client.post(PREFIX + first_path + "/products", headers=product_headers, json={**data, "private": True})
    assert conflict.status_code == 409
    private = client.post(PREFIX + first_path + "/products", headers={**owner, "Idempotency-Key": str(uuid4())},
                          json={"branch_id": first_id, "identity": {"name": "Private fixture"}, "private": True})
    assert private.status_code == 201
    assert get(client, "/medicines/search?q=Test", other).json() == []
    contributions.run(config)
    contributions.run(config)
    queue = get(client, "/admin/submissions", administrator)
    assert queue.status_code == 200, queue.text
    assert len(queue.json()) == 1
    submitted = queue.json()[0]
    assert submitted["status"] == "UNDER_REVIEW"
    assert "business_id" not in submitted
    source = client.post(PREFIX + "/admin/sources", headers=administrator, json={
        "name": "Synthetic integration fixture", "reference": "Integration fixture input",
        "permission_reference": "Isolated synthetic test fixture",
    })
    assert source.status_code == 201, source.text
    decision = client.post(PREFIX + f"/admin/submissions/{submitted['id']}/review", headers=administrator, json={
        "decision": "VERIFIED", "evidence": "Synthetic fixture evidence", "source_id": source.json()["id"],
    })
    assert decision.status_code == 200, decision.text
    medicine = get(client, "/medicines/search?q=Test", other)
    assert medicine.status_code == 200, medicine.text
    master = medicine.json()[0]
    assert master["id"] == decision.json()["master_medicine_id"]
    assert get(client, "/medicines/search?q=Fixture%20ingredient", other).json()[0]["id"] == master["id"]
    if os.getenv("ERP_RUN_SEARCH_SMOKE") == "1":
        search_smoke(client, other)
    contributions.run(config)
    assert get(client, first_path + f"/products?branch_id={first_id}&q=Test", owner).json()[0]["master_medicine_id"] == master["id"]
    copied = client.post(PREFIX + second_path + "/products", headers={**other, "Idempotency-Key": str(uuid4())},
                         json={"branch_id": second_id, "master_medicine_id": master["id"]})
    assert copied.status_code == 201, copied.text
    assert copied.json()["id"] != product.json()["id"]
    inventory_flow(client, owner, first_path, first_id, product.json()["id"], warehouse_id)
    purchase_id = purchase_flow(client, owner, first_path, first_id, product.json()["id"])
    with Session(tenant_engine) as db:
        entries = list(db.scalars(select(AccountingEntry).where(AccountingEntry.reference_id == purchase_id)))
        assert len(entries) == 3
        assert sum(entry.debit for entry in entries) == sum(entry.credit for entry in entries) == Decimal("10.50")
    tenant_engine.dispose()
    platform_admin.dispose()


def search_smoke(client, owner):
    def timed(query):
        started = time.perf_counter()
        response = get(client, "/medicines/search?q=" + query, owner)
        return (time.perf_counter() - started) * 1000, response.status_code

    cases = {"warm": ["Test"] * 60, "uncached": [f"Fixture%20Unmatched{index}" for index in range(60)]}
    for label, queries in cases.items():
        started = time.perf_counter()
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(timed, queries))
        duration = time.perf_counter() - started
        latencies = sorted(value for value, _ in results)
        errors = sum(status != 200 for _, status in results)
        percentiles = [round(latencies[math.ceil(q * len(results)) - 1], 2) for q in (0.50, 0.95, 0.99)]
        print(f"search-smoke {label}: n={len(results)} concurrency=4 p50/p95/p99_ms={percentiles} "
              f"rps={len(results) / duration:.1f} errors={errors} "
              f"os={platform.system()} logical_cpus={os.cpu_count()}")
        assert errors == 0


def inventory_flow(client, owner, business, branch, product, warehouse):
    from datetime import timedelta

    def mutation(path, data, key=None):
        return client.post(PREFIX + business + path, json=data,
                           headers={**owner, "Idempotency-Key": key or str(uuid4())})

    tomorrow = today_india() + timedelta(days=1)
    batch = mutation("/batches", {"branch_id": branch, "product_id": product, "batch_number": "FIXTURE-1",
                                  "expiry_date": tomorrow.isoformat(), "opening_base_units": 20,
                                  "purchase_price": "1.50", "mrp": "2.20"})
    assert batch.status_code == 201, batch.text
    assert batch.json()["purchase_price"] == "1.50"
    batch_id = batch.json()["id"]
    unit = client.put(PREFIX + business + f"/products/{product}/units?branch_id={branch}", headers=owner,
                      json={"label": "strip", "base_units": 5})
    assert unit.status_code == 200, unit.text
    path = f"/batches/{batch_id}/adjustments"
    payload = {"branch_id": branch, "operation": "DAMAGED", "quantity_delta": -2,
               "unit": "strip", "reason": "Damaged test fixture"}
    key = str(uuid4())
    movement = mutation(path, payload, key)
    assert movement.status_code == 200, movement.text
    assert movement.json()["balance"] == 10
    assert mutation(path, payload, key).json()["id"] == movement.json()["id"]
    assert mutation(path, {**payload, "branch_id": warehouse}).status_code == 404
    assert mutation(path, {**payload, "quantity_delta": -3}).status_code == 409
    assert mutation(path, {**payload, "operation": "EXPIRED"}).status_code == 422
    existing = get(client, business + f"/batches?branch_id={branch}&filter=expiring", owner)
    assert existing.json()[0]["base_units"] == 10
    history = get(client, business + f"/batches/{batch_id}/movements?branch_id={branch}", owner)
    assert [row["delta"] for row in history.json()] == [-10, 20]
    with ThreadPoolExecutor(max_workers=2) as pool:
        competing = list(pool.map(lambda _: mutation(path, payload).status_code, range(2)))
    assert sorted(competing) == [200, 409]
    remaining = get(client, business + f"/batches?branch_id={branch}", owner)
    assert remaining.json()[0]["base_units"] == 0
    configured = client.put(PREFIX + business + "/inventory/reorder-points", headers=owner, json={
        "branch_id": branch, "product_id": product, "reorder_point": 5,
    })
    assert configured.status_code == 200, configured.text
    alerts = get(client, business + f"/inventory/stock-alerts?branch_id={branch}", owner)
    assert alerts.json()[0]["status"] == "OUT_OF_STOCK"


def purchase_flow(client, owner, business, branch, product):
    from datetime import timedelta

    query = f"?branch_id={branch}"
    supplier = client.post(PREFIX + business + "/suppliers" + query, headers=owner, json={"name": "Fixture Supplier"})
    assert supplier.status_code == 201, supplier.text
    supplier_id = supplier.json()["id"]
    item = {"product_id": product, "batch_number": "PURCHASE-FIXTURE",
            "expiry_date": (today_india() + timedelta(days=30)).isoformat(), "quantity": 5, "free_quantity": 1,
            "purchase_rate": "2.00", "mrp_per_base_unit": "3.00", "discount_amount": "0.50", "tax_amount": "1.00"}
    payload = {"branch_id": branch, "supplier_id": supplier_id, "invoice_number": "FIXTURE-PO-A",
               "invoice_date": today_india().isoformat(), "total": "10.50", "items": [item]}
    endpoint = PREFIX + business + "/purchases"
    key = {**owner, "Idempotency-Key": str(uuid4())}
    assert client.post(endpoint, headers=key, json={**payload, "total": "10.00"}).status_code == 422
    assert client.post(endpoint, headers=key, json={
        **payload, "total": "21.00",
        "items": [item, {**item, "batch_number": "ZZZ-FIXTURE", "unit": "unknown"}],
    }).status_code == 422
    assert get(client, business + "/purchases" + query, owner).json() == []
    assert not any(row["batch_number"] == item["batch_number"] for row in get(client, business + "/batches" + query, owner).json())
    posted = client.post(endpoint, headers=key, json=payload)
    assert posted.status_code == 201, posted.text
    invoice = posted.json()
    assert invoice["net_amount"] == "9.50"
    assert client.post(endpoint, headers=key, json=payload).json()["id"] == invoice["id"]
    assert client.post(endpoint, headers={**owner, "Idempotency-Key": str(uuid4())}, json=payload).status_code == 409
    assert get(client, business + f"/purchases/{invoice['id']}" + query, owner).json()["items"][0]["base_units"] == 6
    balance = get(client, business + f"/suppliers/{supplier_id}/ledger" + query, owner)
    assert balance.json() == [{"invoice_id": invoice["id"], "increase": "10.50", "posted_on": payload["invoice_date"]}]
    batches = get(client, business + "/batches" + query, owner).json()
    assert next(row for row in batches if row["batch_number"] == item["batch_number"])["base_units"] == 6
    assert get(client, business + "/inventory/stock-alerts" + query, owner).json() == []
    return invoice["id"]
