"""Create one verified owner account and provisioned active business per shop category."""

from __future__ import annotations

import json
import sys
import time
from datetime import timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
SCRIPTS = ROOT / "scripts"
sys.path.insert(0, str(BACKEND))
sys.path.insert(0, str(SCRIPTS))

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.database.base import now
from app.database.platform import Business, BusinessCategory, BusinessMember, ProvisioningJob, User
from app.modules.auth.security import passwords
from app.modules.businesses.categories import workspace_profile
from app.modules.businesses.schemas import Registration
from app.workers.provision import engine, provision
from local_erp import application_env, local_secrets

DEMO_PASSWORD = "SmartErp@2026"

# Tailored Indian demo owners & businesses across all 23 shop categories.
CATEGORY_SPECS: dict[str, dict[str, str]] = {
    "pharmacy": {
        "full_name": "Aarav Sharma",
        "business_name": "CarePlus Pharmacy & Medicos",
        "mode": "RETAIL",
        "city": "Pune",
        "state": "Maharashtra",
        "pin": "411001",
        "dl": "DL-MH-2026-1001",
    },
    "distributor": {
        "full_name": "Vikram Mehta",
        "business_name": "MedLine Pharma Distributors",
        "mode": "WHOLESALE",
        "city": "Ahmedabad",
        "state": "Gujarat",
        "pin": "380009",
        "dl": "DL-GJ-2026-1002",
    },
    "wholesale": {
        "full_name": "Rohan Kapoor",
        "business_name": "Apex Drug & Pharma Wholesale",
        "mode": "WHOLESALE",
        "city": "New Delhi",
        "state": "Delhi",
        "pin": "110006",
        "dl": "DL-DL-2026-1003",
    },
    "healthcare": {
        "full_name": "Priya Nair",
        "business_name": "WellnessCare Health Store",
        "mode": "RETAIL",
        "city": "Kochi",
        "state": "Kerala",
        "pin": "682011",
    },
    "equipment": {
        "full_name": "Karan Verma",
        "business_name": "MediTech Surgical Equipment",
        "mode": "BOTH",
        "city": "Jaipur",
        "state": "Rajasthan",
        "pin": "302001",
    },
    "grocery": {
        "full_name": "Suresh Gupta",
        "business_name": "Apna Bazaar Kirana & Mart",
        "mode": "RETAIL",
        "city": "Lucknow",
        "state": "Uttar Pradesh",
        "pin": "226001",
    },
    "meat": {
        "full_name": "Imran Qureshi",
        "business_name": "FreshCut Meat & Seafood",
        "mode": "RETAIL",
        "city": "Hyderabad",
        "state": "Telangana",
        "pin": "500001",
    },
    "garage": {
        "full_name": "Manpreet Singh",
        "business_name": "SpeedFix Auto Garage & Spares",
        "mode": "RETAIL",
        "city": "Chandigarh",
        "state": "Chandigarh",
        "pin": "160022",
    },
    "bakery": {
        "full_name": "Neha Joshi",
        "business_name": "Golden Crust Bakery & Sweets",
        "mode": "RETAIL",
        "city": "Indore",
        "state": "Madhya Pradesh",
        "pin": "452001",
    },
    "dairy": {
        "full_name": "Ramesh Yadav",
        "business_name": "Amrit Fresh Dairy Booth",
        "mode": "RETAIL",
        "city": "Patna",
        "state": "Bihar",
        "pin": "800001",
    },
    "electronics": {
        "full_name": "Deepak Bansal",
        "business_name": "VoltZone Mobiles & Electronics",
        "mode": "RETAIL",
        "city": "Noida",
        "state": "Uttar Pradesh",
        "pin": "201301",
    },
    "fashion": {
        "full_name": "Ananya Kulkarni",
        "business_name": "Trendz Garments & Footwear",
        "mode": "RETAIL",
        "city": "Nagpur",
        "state": "Maharashtra",
        "pin": "440001",
    },
    "furniture": {
        "full_name": "Harish Chauhan",
        "business_name": "HomeCraft Furniture Studio",
        "mode": "RETAIL",
        "city": "Dehradun",
        "state": "Uttarakhand",
        "pin": "248001",
    },
    "general": {
        "full_name": "Vinod Tiwari",
        "business_name": "Bharat Super General Store",
        "mode": "RETAIL",
        "city": "Bhopal",
        "state": "Madhya Pradesh",
        "pin": "462001",
    },
    "hardware": {
        "full_name": "Mahesh Patel",
        "business_name": "Shakti Hardware & Electricals",
        "mode": "BOTH",
        "city": "Surat",
        "state": "Gujarat",
        "pin": "395003",
    },
    "jewellery": {
        "full_name": "Kavita Jain",
        "business_name": "Swarna Palace Jewellers",
        "mode": "RETAIL",
        "city": "Udaipur",
        "state": "Rajasthan",
        "pin": "313001",
    },
    "pet": {
        "full_name": "Siddharth Rao",
        "business_name": "PawsCare Pet Supplies",
        "mode": "RETAIL",
        "city": "Bengaluru",
        "state": "Karnataka",
        "pin": "560001",
    },
    "produce": {
        "full_name": "Gopal Deshmukh",
        "business_name": "Kisan Fresh Fruits & Veggies",
        "mode": "RETAIL",
        "city": "Nashik",
        "state": "Maharashtra",
        "pin": "422001",
    },
    "restaurant": {
        "full_name": "Pooja Malhotra",
        "business_name": "SpiceRoute Cafe & Kitchen",
        "mode": "RETAIL",
        "city": "Gurugram",
        "state": "Haryana",
        "pin": "122001",
    },
    "salon": {
        "full_name": "Ritika Kapoor",
        "business_name": "GlowStudio Salon & Beauty",
        "mode": "RETAIL",
        "city": "Mumbai",
        "state": "Maharashtra",
        "pin": "400050",
    },
    "services": {
        "full_name": "Nikhil Joshi",
        "business_name": "QuickServe Local Services",
        "mode": "RETAIL",
        "city": "Thane",
        "state": "Maharashtra",
        "pin": "400601",
    },
    "stationery": {
        "full_name": "Sunita Mishra",
        "business_name": "Vidya Books & Stationery",
        "mode": "BOTH",
        "city": "Varanasi",
        "state": "Uttar Pradesh",
        "pin": "221001",
    },
    "other": {
        "full_name": "Arjun Menon",
        "business_name": "Naya Enterprise Small Biz",
        "mode": "RETAIL",
        "city": "Chennai",
        "state": "Tamil Nadu",
        "pin": "600001",
    },
}


def build_config() -> Settings:
    state = ROOT / ".erp-local"
    env, _, _ = application_env(local_secrets(state))
    return Settings(
        app_env=env["APP_ENV"],
        platform_dsn=env["PLATFORM_DSN"],
        catalogue_dsn=env["CATALOGUE_DSN"],
        provisioner_dsn=env["PROVISIONER_DSN"],
        tenant_account_host=env["TENANT_ACCOUNT_HOST"],
        jwt_secret=env["JWT_SECRET"],
        otp_secret=env["OTP_SECRET"],
        tenant_key=env["TENANT_KEY"],
        redis_url=env["REDIS_URL"],
        broker_url=env["BROKER_URL"],
    )


def seed_all() -> list[dict]:
    config = build_config()
    platform_engine = engine(config.platform_dsn.get_secret_value(), config)
    results: list[dict] = []
    pending_provision: list[str] = []

    try:
        with Session(platform_engine) as db:
            categories = list(
                db.scalars(
                    select(BusinessCategory)
                    .where(BusinessCategory.active.is_(True))
                    .order_by(BusinessCategory.code)
                )
            )
            password_hash = passwords.hash(DEMO_PASSWORD)
            timestamp = now()
            expires_at = timestamp + timedelta(days=30)

            for index, cat in enumerate(categories, start=101):
                spec = CATEGORY_SPECS.get(
                    cat.code,
                    {
                        "full_name": f"{cat.name.split()[0]} Owner",
                        "business_name": f"{cat.name} Demo Hub",
                        "mode": "RETAIL",
                        "city": "Pune",
                        "state": "Maharashtra",
                        "pin": "411001",
                    },
                )
                email = f"{cat.code}@example.com"
                mobile = f"+919810000{index:03d}"

                user = db.scalar(select(User).where(User.email == email))
                if user is None:
                    user = User(
                        full_name=spec["full_name"],
                        email=email,
                        mobile=mobile,
                        password_hash=password_hash,
                        email_verified_at=timestamp,
                        mobile_verified_at=timestamp,
                        terms_accepted_at=timestamp,
                        privacy_accepted_at=timestamp,
                        active=True,
                    )
                    db.add(user)
                    db.flush()

                owned = db.scalar(
                    select(Business)
                    .join(BusinessMember, BusinessMember.business_id == Business.id)
                    .where(
                        BusinessMember.user_id == user.id,
                        BusinessMember.owner.is_(True),
                        Business.category_code == cat.code,
                    )
                )

                if owned is None:
                    profile = workspace_profile(cat.code)
                    dl = spec.get("dl") or (f"DL-ERP-2026-{index:04d}" if profile.drug_licence_required else None)
                    prefix = "".join(c for c in cat.code.upper() if c.isalnum())[:6] or "INV"
                    reg = Registration.model_validate(
                        {
                            "name": spec["business_name"],
                            "owner_name": user.full_name,
                            "category_code": cat.code,
                            "business_type": spec["mode"],
                            "mobile": user.mobile,
                            "email": user.email,
                            "drug_licence_number": dl,
                            "address": f"Shop {index - 100}, Main Market Road, {spec['city']}",
                            "state": spec["state"],
                            "city": spec["city"],
                            "pin": spec["pin"],
                            "invoice_prefix": prefix,
                            "currency": "INR",
                            "language": "en",
                            "first_branch": {
                                "name": "Main Branch",
                                "code": "MAIN",
                                "address": f"Ground Floor, Market Complex, {spec['city']}",
                            },
                            "additional_branches": [],
                        }
                    )
                    owned = Business(
                        name=reg.name,
                        category_code=cat.code,
                        business_type=reg.business_type,
                        status="PENDING",
                        plan_code="monthly",
                        subscription_status="ACTIVE",
                        subscription_expires_at=expires_at,
                        registration=reg.model_dump(mode="json"),
                    )
                    db.add(owned)
                    db.flush()
                    db.add(BusinessMember(business_id=owned.id, user_id=user.id, owner=True, active=True))
                    db.add(ProvisioningJob(business_id=owned.id, status="PENDING"))

                if owned.status != "ACTIVE":
                    if owned.status in ("DRAFT", "FAILED"):
                        job = db.get(ProvisioningJob, owned.id)
                        if job is None:
                            db.add(ProvisioningJob(business_id=owned.id, status="PENDING"))
                        else:
                            job.status = "PENDING"
                        owned.status = "PENDING"
                    pending_provision.append(owned.id)

                results.append(
                    {
                        "category_code": cat.code,
                        "category_name": cat.name,
                        "owner_name": user.full_name,
                        "email": user.email,
                        "mobile": user.mobile,
                        "mobile_10": user.mobile.removeprefix("+91"),
                        "password": DEMO_PASSWORD,
                        "business_id": owned.id,
                        "business_name": owned.name,
                        "business_type": owned.business_type,
                        "plan_code": owned.plan_code,
                    }
                )
            db.commit()
    finally:
        platform_engine.dispose()

    for business_id in pending_provision:
        provision(config, business_id)
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            with Session(engine(config.platform_dsn.get_secret_value(), config)) as check_db:
                biz = check_db.get(Business, business_id)
                status = biz.status if biz else "MISSING"
            if status == "ACTIVE":
                break
            if status == "FAILED":
                raise RuntimeError(f"Provisioning failed for business_id={business_id}")
            time.sleep(0.5)
        else:
            raise RuntimeError(f"Timed out waiting for business_id={business_id} to become ACTIVE")

    with Session(engine(config.platform_dsn.get_secret_value(), config)) as db:
        status_map = dict(db.execute(select(Business.id, Business.status)).all())
    for item in results:
        item["status"] = status_map.get(item["business_id"], "UNKNOWN")

    return results


if __name__ == "__main__":
    accounts = seed_all()
    print(json.dumps(accounts, indent=2, ensure_ascii=False))
