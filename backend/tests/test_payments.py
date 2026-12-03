import hashlib
import hmac
import secrets
import time
from pathlib import Path

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from razorpay.errors import BadRequestError, ServerError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.database.platform import Business, PaymentOrder, PlatformAdmin, User
from app.main import create_app
from app.modules.auth.totp import code as totp_code
from app.workers.provision import engine
from test_auth import PASSWORD, PREFIX, create_user, get, post


class FakeOrderApi:
    def __init__(self, error=None):
        self.calls = []
        self.error = error

    def create(self, payload):
        self.calls.append(payload)
        if self.error is not None:
            raise self.error
        return {
            "id": f"order_test_{len(self.calls):04d}",
            "amount": payload["amount"],
            "currency": payload["currency"],
            "receipt": payload["receipt"],
        }


class FakeRazorpayClient:
    def __init__(self, error=None):
        self.order = FakeOrderApi(error=error)


def _payment_client(tmp_path: Path, *, key_id: str | None = "rzp_test_sample_key",
                    key_secret: str | None = "secret_test_value_123456", razorpay_error=None):
    from conftest import Mailbox, TestRedis, migrate

    for schema in ("platform", "catalogue"):
        migrate("sqlite:///" + (tmp_path / f"{schema}.db").as_posix(), schema)
    config = Settings(
        app_env="testing",
        platform_dsn="sqlite+aiosqlite:///" + (tmp_path / "platform.db").as_posix(),
        catalogue_dsn="sqlite+aiosqlite:///" + (tmp_path / "catalogue.db").as_posix(),
        jwt_secret=secrets.token_urlsafe(40),
        otp_secret=secrets.token_urlsafe(40),
        tenant_key=Fernet.generate_key().decode(),
        razorpay_key_id=key_id,
        razorpay_key_secret=key_secret,
    )
    app = create_app(config, delivery=Mailbox(), redis=TestRedis())
    app.state.razorpay = FakeRazorpayClient(error=razorpay_error)
    return app, config


def _sign(order_id: str, payment_id: str, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), f"{order_id}|{payment_id}".encode("utf-8"), hashlib.sha256).hexdigest()


def test_create_order_and_verify_payment_monthly_upi_and_yearly_card(tmp_path: Path):
    app, config = _payment_client(tmp_path)
    secret = config.razorpay_key_secret.get_secret_value()
    with TestClient(app) as client:
        mailbox = app.state.delivery
        _, auth = create_user(client, mailbox)

        first_shop = client.post(
            PREFIX + "/businesses",
            headers=auth,
            json={"name": "Care Plus Meds", "category_code": "pharmacy"},
        ).json()
        plans_before = get(client, "/plans", auth).json()
        assert plans_before["trial_plan_available"] is True
        assert plans_before["free_plan_available"] is False
        assert [(p["code"], p["amount_paise"]) for p in plans_before["plans"]] == [
            ("trial", 100),
            ("monthly", 19900),
            ("yearly", 238800),
        ]

        # Inactive Free Plan cannot be activated unless enabled by Admin
        assert (
            client.post(
                PREFIX + "/payments/activate-free",
                headers=auth,
                json={"business_id": first_shop["id"], "plan_code": "free"},
            ).status_code
            == 404
        )

        # Purchase 1 Month Trial Offer (Rs 1 = 100 paise) via UPI
        trial_order = client.post(
            "/api/create-order",
            headers=auth,
            json={
                "amount": 100,
                "currency": "INR",
                "plan_code": "trial",
                "business_id": first_shop["id"],
                "payment_method": "UPI",
                "receipt": "rcpt_trial_01",
            },
        )
        assert trial_order.status_code == 200, trial_order.text
        trial_data = trial_order.json()
        assert trial_data["amount"] == 100

        trial_sig = _sign(trial_data["order_id"], "pay_trial_001", secret)
        trial_verify = client.post(
            "/api/verify-payment",
            headers=auth,
            json={
                "razorpay_order_id": trial_data["order_id"],
                "razorpay_payment_id": "pay_trial_001",
                "razorpay_signature": trial_sig,
                "payment_method": "UPI",
            },
        )
        assert trial_verify.status_code == 200, trial_verify.text
        assert trial_verify.json()["plan_code"] == "trial"
        assert trial_verify.json()["subscription_status"] == "ACTIVE"

        # 2nd shop cannot reuse the 1-time Rs 1 Trial Offer
        second_shop = client.post(
            PREFIX + "/businesses",
            headers=auth,
            json={"name": "Care Plus Branch 2", "category_code": "grocery"},
        ).json()
        plans_after = get(client, "/plans", auth).json()
        assert plans_after["trial_plan_available"] is False
        assert (
            client.post(
                "/api/create-order",
                headers=auth,
                json={
                    "amount": 100,
                    "currency": "INR",
                    "plan_code": "trial",
                    "business_id": second_shop["id"],
                    "payment_method": "UPI",
                },
            ).status_code
            == 409
        )

        # Monthly Rs 199 UPI order + signature verification
        order_resp = client.post(
            "/api/create-order",
            headers=auth,
            json={
                "amount": 19900,
                "currency": "INR",
                "plan_code": "monthly",
                "business_id": second_shop["id"],
                "payment_method": "UPI",
                "receipt": "rcpt_monthly_01",
            },
        )
        assert order_resp.status_code == 200, order_resp.text
        order_data = order_resp.json()
        assert order_data["amount"] == 19900
        assert order_data["currency"] == "INR"
        assert order_data["key_id"] == "rzp_test_sample_key"
        assert "N8ly" not in str(order_data)

        # Missing fields / tampered signature must return 400 and NOT mark paid
        assert (
            client.post("/api/verify-payment", json={"razorpay_order_id": order_data["order_id"]}).status_code
            == 400
        )
        bad_sig = client.post(
            "/api/verify-payment",
            headers=auth,
            json={
                "razorpay_order_id": order_data["order_id"],
                "razorpay_payment_id": "pay_fake_001",
                "razorpay_signature": "bad_signature_hex",
            },
        )
        assert bad_sig.status_code == 400

        # Valid HMAC-SHA256 verification succeeds and marks subscription ACTIVE
        sig = _sign(order_data["order_id"], "pay_valid_001", secret)
        verify_resp = client.post(
            "/api/verify-payment",
            headers=auth,
            json={
                "razorpay_order_id": order_data["order_id"],
                "razorpay_payment_id": "pay_valid_001",
                "razorpay_signature": sig,
                "payment_method": "UPI",
            },
        )
        assert verify_resp.status_code == 200, verify_resp.text
        assert verify_resp.json()["verified"] is True
        assert verify_resp.json()["subscription_status"] == "ACTIVE"
        assert verify_resp.json()["plan_code"] == "monthly"

        # Upgrade / Yearly Rs 2,388 (199 x 12) Card order
        yearly_order = client.post(
            "/api/create-order",
            headers=auth,
            json={
                "amount": 238800,
                "currency": "INR",
                "plan_code": "yearly",
                "business_id": second_shop["id"],
                "payment_method": "CARD",
            },
        ).json()
        yearly_sig = _sign(yearly_order["order_id"], "pay_yearly_002", secret)
        yearly_verify = client.post(
            "/api/verify-payment",
            headers=auth,
            json={
                "razorpay_order_id": yearly_order["order_id"],
                "razorpay_payment_id": "pay_yearly_002",
                "razorpay_signature": yearly_sig,
                "payment_method": "CARD",
            },
        )
        assert yearly_verify.status_code == 200
        assert yearly_verify.json()["plan_code"] == "yearly"

        with Session(engine(config.platform_dsn.get_secret_value(), config)) as db:
            biz = db.get(Business, second_shop["id"])
            assert biz is not None
            assert biz.plan_code == "yearly"
            assert biz.subscription_status == "ACTIVE"
            orders = db.scalars(select(PaymentOrder).where(PaymentOrder.business_id == second_shop["id"])).all()
            assert [row.status for row in orders].count("PAID") == 2


def test_create_order_error_handling_and_admin_plans(tmp_path: Path):
    # Minimum amount (<100 paise) -> 400; missing credentials -> 401
    (tmp_path / "no_key").mkdir(exist_ok=True)
    app_no_key, _ = _payment_client(tmp_path / "no_key", key_id=None, key_secret=None)
    with TestClient(app_no_key) as client:
        assert client.post("/api/create-order", json={"amount": 50, "currency": "INR"}).status_code == 400
        assert client.post("/api/create-order", json={"amount": 20000, "currency": "INR"}).status_code == 401

    # Upstream Razorpay auth failure -> 401
    (tmp_path / "auth_err").mkdir(exist_ok=True)
    app_auth_err, _ = _payment_client(
        tmp_path / "auth_err", razorpay_error=BadRequestError("Authentication failed")
    )
    with TestClient(app_auth_err) as client:
        assert client.post("/api/create-order", json={"amount": 20000, "currency": "INR"}).status_code == 401

    # Upstream Razorpay gateway/server error -> 500
    (tmp_path / "srv_err").mkdir(exist_ok=True)
    app_srv_err, config = _payment_client(
        tmp_path / "srv_err", razorpay_error=ServerError("Upstream down")
    )
    with TestClient(app_srv_err) as client:
        assert client.post("/api/create-order", json={"amount": 20000, "currency": "INR"}).status_code == 500

        # Admin can inspect and configure plans
        mailbox = app_srv_err.state.delivery
        create_user(client, mailbox, email="admin@example.com", mobile="+916000013199")
        totp_secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"
        with Session(engine(config.platform_dsn.get_secret_value(), config)) as db:
            admin_user = db.scalar(select(User).where(User.email == "admin@example.com"))
            assert admin_user is not None
            cipher = Fernet(config.tenant_key.get_secret_value().encode())
            db.add(
                PlatformAdmin(
                    user_id=admin_user.id,
                    active=True,
                    totp_credential=cipher.encrypt(totp_secret.encode()).decode(),
                )
            )
            db.commit()

        admin_login = client.post(
            PREFIX + "/admin/login",
            json={
                "identifier": "admin@example.com",
                "password": PASSWORD,
                "code": totp_code(totp_secret, int(time.time()) // 30),
            },
        )
        assert admin_login.status_code == 200, admin_login.text
        admin_headers = {"Authorization": "Bearer " + admin_login.json()["access_token"]}

        admin_plans = get(client, "/admin/plans", admin_headers)
        assert admin_plans.status_code == 200
        assert len(admin_plans.json()) == 4

        # Admin can activate the 1 Free Plan allowance and also update yearly pricing
        enable_free = client.put(
            PREFIX + "/admin/plans/free",
            headers=admin_headers,
            json={
                "name": "Free Starter",
                "name_hi": "मुफ़्त प्लान",
                "description": "Enabled by admin",
                "interval": "FREE",
                "amount_paise": 0,
                "duration_days": 30,
                "is_free": True,
                "active": True,
                "sort_order": 4,
            },
        )
        assert enable_free.status_code == 200
        assert enable_free.json()["active"] is True

        _, owner_auth = create_user(client, mailbox, email="owner@example.com", mobile="+916000013200")
        shop_a = client.post(
            PREFIX + "/businesses",
            headers=owner_auth,
            json={"name": "Owner Shop A", "category_code": "pharmacy"},
        ).json()
        shop_b = client.post(
            PREFIX + "/businesses",
            headers=owner_auth,
            json={"name": "Owner Shop B", "category_code": "grocery"},
        ).json()
        assert (
            client.post(
                PREFIX + "/payments/activate-free",
                headers=owner_auth,
                json={"business_id": shop_a["id"], "plan_code": "free"},
            ).status_code
            == 200
        )
        assert (
            client.post(
                PREFIX + "/payments/activate-free",
                headers=owner_auth,
                json={"business_id": shop_b["id"], "plan_code": "free"},
            ).status_code
            == 409
        )

        update_yearly = client.put(
            PREFIX + "/admin/plans/yearly",
            headers=admin_headers,
            json={
                "name": "Yearly Plan",
                "name_hi": "वार्षिक प्लान",
                "description": "Updated annual plan",
                "interval": "YEARLY",
                "amount_paise": 238800,
                "duration_days": 365,
                "is_free": False,
                "active": True,
                "sort_order": 3,
            },
        )
        assert update_yearly.status_code == 200
        assert update_yearly.json()["amount_paise"] == 238800
