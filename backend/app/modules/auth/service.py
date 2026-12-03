import asyncio
import hmac
import secrets
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import select, update

from app.database.base import now, uid
from app.database.platform import OtpVerification, PlatformAudit, User, UserSession
from app.modules.auth.security import code_digest

TTL = timedelta(minutes=10)
COOLDOWN = timedelta(seconds=60)


def identity_filter(identifier):
    return User.email == identifier if "@" in identifier else User.mobile == identifier


def challenge_channel(purpose, identifier):
    if purpose == "verify_email" or (purpose == "reset_password" and "@" in identifier):
        return "email"
    return "sms"


async def prepare_challenge(db, config, user, purpose, identifier):
    channel = challenge_channel(purpose, identifier)
    issued = now()
    challenge = await db.scalar(
        select(OtpVerification).where(
            OtpVerification.user_id == user.id, OtpVerification.purpose == purpose,
        ).with_for_update()
    )
    if challenge and challenge.issued_at + COOLDOWN > issued:
        return None
    if challenge is None:
        challenge = OtpVerification(id=uid(), user_id=user.id, purpose=purpose)
        db.add(challenge)
    code = f"{secrets.randbelow(1_000_000):06d}"
    destination = user.email if channel == "email" else user.mobile
    challenge.digest = code_digest(config.otp_secret.get_secret_value(), challenge.id, purpose, destination + ":" + code)
    challenge.attempts = 0
    challenge.issued_at = issued
    challenge.expires_at = issued + TTL
    challenge.consumed_at = None
    return (channel, destination, code, purpose)


async def deliver(delivery, messages):
    if not messages:
        return
    results = await asyncio.gather(*(delivery.send(*message) for message in messages), return_exceptions=True)
    if any(isinstance(result, BaseException) for result in results):
        raise HTTPException(503, "Code delivery is temporarily unavailable. Try again after one minute.")


async def consume_challenge(db, config, data):
    user = await db.scalar(select(User).where(identity_filter(data.identifier)).with_for_update())
    if user is None or not user.active:
        return None
    challenge = await db.scalar(
        select(OtpVerification).where(
            OtpVerification.user_id == user.id, OtpVerification.purpose == data.purpose,
        ).with_for_update()
    )
    if not challenge or challenge.consumed_at or challenge.expires_at <= now() or challenge.attempts >= 5:
        return None
    expected = code_digest(
        config.otp_secret.get_secret_value(), challenge.id, data.purpose, data.identifier + ":" + data.code,
    )
    if not hmac.compare_digest(challenge.digest, expected):
        challenge.attempts += 1
        return None
    challenge.consumed_at = now()
    return user


async def revoke_sessions(db, user_id, action):
    await db.execute(
        update(UserSession).where(UserSession.user_id == user_id, UserSession.revoked_at.is_(None))
        .values(revoked_at=now())
    )
    db.add(PlatformAudit(actor_id=user_id, action=action))
