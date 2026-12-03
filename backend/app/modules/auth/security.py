import hashlib
import hmac
import secrets
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.database.base import now
from app.database.platform import RefreshToken, UserSession

passwords = PasswordHasher()
DUMMY_HASH = passwords.hash(secrets.token_urlsafe(32))


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def code_digest(secret: str, challenge_id: str, purpose: str, code: str) -> str:
    return hmac.digest(secret.encode(), f"{challenge_id}:{purpose}:{code}".encode(), "sha256").hex()


def matches_password(password_hash: str, password: str) -> bool:
    try:
        return passwords.verify(password_hash, password)
    except (InvalidHashError, VerificationError):
        return False


def issue_tokens(db, user, session, config):
    refresh = secrets.token_urlsafe(48)
    db.add(RefreshToken(digest=digest(refresh), session_id=session.id))
    issued = datetime.now(UTC)
    access = jwt.encode(
        {"sub": user.id, "sid": session.id, "iat": issued,
         "exp": issued + timedelta(minutes=config.access_minutes), "iss": "smart-medical-erp",
         "aud": "erp-api", "kind": "access"},
        config.jwt_secret.get_secret_value(), algorithm="HS256",
    )
    return {"access_token": access, "refresh_token": refresh, "token_type": "bearer"}


async def create_session(db, user, device_name, config, admin_mfa_at=None):
    session = UserSession(
        user_id=user.id, device_name=device_name,
        expires_at=now() + timedelta(days=config.refresh_days),
        admin_mfa_at=admin_mfa_at,
    )
    db.add(session)
    await db.flush()
    return issue_tokens(db, user, session, config)
