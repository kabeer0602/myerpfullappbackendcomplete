import argparse
import asyncio
from getpass import getpass

from cryptography.fernet import Fernet
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.config import settings
from app.database.platform import PlatformAdmin, PlatformAudit, User
from app.database.runtime import db_engine
from app.modules.auth.service import revoke_sessions
from app.modules.auth.totp import decode_secret


async def assign_admin(email, totp_secret):
    configuration = settings()
    engine = db_engine(configuration.platform_dsn.get_secret_value(), configuration)
    cipher = Fernet(configuration.tenant_key.get_secret_value().encode())
    try:
        async with async_sessionmaker(engine)() as db:
            user = await db.scalar(select(User).where(User.email == email.casefold()))
            if not user or not user.active or not user.email_verified_at or not user.mobile_verified_at:
                raise SystemExit("A verified active account is required")
            assignment = await db.get(PlatformAdmin, user.id)
            credential = cipher.encrypt(totp_secret.encode()).decode()
            if assignment:
                assignment.active = True
                assignment.totp_credential = credential
                assignment.totp_last_step = None
                await revoke_sessions(db, user.id, "administrator_factor_replaced")
            else:
                db.add(PlatformAdmin(user_id=user.id, active=True, totp_credential=credential))
            db.add(PlatformAudit(actor_id=None, subject_id=user.id, action="administrator_assigned"))
            await db.commit()
    finally:
        await engine.dispose()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("command", choices=["assign-admin"])
    parser.add_argument("email")
    args = parser.parse_args()
    secret = getpass("Base32 authenticator secret (at least 160 bits): ")
    try:
        decode_secret(secret)
    except ValueError:
        raise SystemExit("Enter a valid base32 authenticator secret") from None
    asyncio.run(assign_admin(args.email, secret))


if __name__ == "__main__":
    main()
