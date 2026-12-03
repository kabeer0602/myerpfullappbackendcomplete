from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.platform import OtpVerification, User
from app.workers.provision import engine

PASSWORD = "correct-horse-77!"
PREFIX = "/api/v1"


def post(client, path, **payload):
    return client.post(PREFIX + path, json=payload)


def get(client, path, headers=None):
    return client.get(PREFIX + path, headers=headers)


def create_user(client, mailbox, email="alice@example.com", mobile="+916000013141", **business):
    signup = post(client, "/auth/signup", full_name="Alice Patel", email=email, mobile=mobile,
                  password=PASSWORD, confirm_password=PASSWORD, accept_terms=True, accept_privacy=True, **business)
    assert signup.status_code == 201, signup.text
    assert post(client, "/auth/login", identifier=email, password=PASSWORD).status_code == 403
    for destination, purpose in ((email, "verify_email"), (mobile, "verify_mobile")):
        response = post(client, "/auth/verify", identifier=destination, purpose=purpose,
                        code=mailbox.messages[destination, purpose])
        assert response.status_code == 200, response.text
    login = post(client, "/auth/login", identifier=email, password=PASSWORD, device_name="Test Android")
    assert login.status_code == 200, login.text
    tokens = login.json()
    return tokens, {"Authorization": "Bearer " + tokens["access_token"]}


def test_signup_rotates_tokens_and_revokes_on_reuse(auth_app):
    client, mailbox, config = auth_app
    initial, auth = create_user(client, mailbox)
    assert get(client, "/auth/me", auth).json()["full_name"] == "Alice Patel"
    assert get(client, "/auth/sessions", auth).json()[0]["current"] is True
    with Session(engine(config.platform_dsn.get_secret_value(), config)) as database:
        assert database.scalar(select(User.password_hash)).startswith("$argon2id$")
        assert all(len(digest) == 64 and digest not in mailbox.messages.values()
                   for digest in database.scalars(select(OtpVerification.digest)))
    rotated = post(client, "/auth/refresh", refresh_token=initial["refresh_token"])
    assert rotated.status_code == 200, rotated.text
    assert rotated.json()["refresh_token"] != initial["refresh_token"]
    assert post(client, "/auth/refresh", refresh_token=initial["refresh_token"]).status_code == 401
    assert get(client, "/auth/me", auth).status_code == 401
    assert post(client, "/auth/refresh", refresh_token=rotated.json()["refresh_token"]).status_code == 401


def test_otp_and_recovery(auth_app):
    client, mailbox, _ = auth_app
    email, mobile = "alice@example.com", "+916000013141"
    _, auth = create_user(client, mailbox, email, mobile)
    assert post(client, "/auth/challenges", purpose="mobile_login", identifier=mobile).status_code == 202
    code = mailbox.messages[mobile, "mobile_login"]
    assert post(client, "/auth/challenges", purpose="mobile_login", identifier=mobile).status_code == 202
    assert mailbox.messages[mobile, "mobile_login"] == code
    wrong = "000000" if code != "000000" else "999999"
    assert post(client, "/auth/verify", purpose="mobile_login", identifier=mobile, code=wrong).status_code == 400
    assert post(client, "/auth/verify", purpose="mobile_login", identifier=mobile, code=code).status_code == 200
    assert post(client, "/auth/verify", purpose="mobile_login", identifier=mobile, code=code).status_code == 400
    assert post(client, "/auth/challenges", purpose="reset_password", identifier=email).status_code == 202
    data = dict(purpose="reset_password", code=mailbox.messages[email, "reset_password"],
                password="new correct horse!", confirm_password="new correct horse!")
    assert post(client, "/auth/reset-password", identifier=mobile, **data).status_code == 400
    assert post(client, "/auth/reset-password", identifier=email, **data).status_code == 204
    assert get(client, "/auth/me", auth).status_code == 401
    assert post(client, "/auth/login", identifier=mobile, password=PASSWORD).status_code == 401
    login_a = post(client, "/auth/login", identifier=mobile, password="new correct horse!", device_name="Device A")
    login_b = post(client, "/auth/login", identifier=mobile, password="new correct horse!", device_name="Device B")
    assert login_a.status_code == 200 and login_b.status_code == 200
    auth_a = {"Authorization": "Bearer " + login_a.json()["access_token"]}
    auth_b = {"Authorization": "Bearer " + login_b.json()["access_token"]}
    assert client.delete(PREFIX + "/auth/sessions/current", headers=auth_a).status_code == 204
    assert get(client, "/auth/me", auth_a).status_code == 401
    assert get(client, "/auth/me", auth_b).status_code == 200


def test_validation_does_not_return_secrets(auth_app):
    client, _, _ = auth_app
    response = post(client, "/auth/login", identifier="x", password={"secret": "do-not-return"})
    assert response.status_code == 422
    assert "do-not-return" not in response.text
    assert response.headers["X-Request-ID"]


def test_deactivation_revokes_devices_and_blocks_login(auth_app):
    client, mailbox, _ = auth_app
    tokens, auth = create_user(client, mailbox)
    endpoint = PREFIX + "/auth/deactivate"
    assert client.post(endpoint, headers=auth, json={"password": "wrong password"}).status_code == 403
    assert client.post(endpoint, headers=auth, json={"password": PASSWORD}).status_code == 204
    assert get(client, "/auth/me", auth).status_code == 401
    assert post(client, "/auth/refresh", refresh_token=tokens["refresh_token"]).status_code == 401
    assert post(client, "/auth/login", identifier="alice@example.com", password=PASSWORD).status_code == 401
