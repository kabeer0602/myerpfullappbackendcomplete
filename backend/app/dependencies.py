from dataclasses import dataclass

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select

from app.database.base import now
from app.database.platform import Business, BusinessMember, PlatformAdmin, TenantRegistry, User, UserSession
from app.modules.auth.security import digest

bearer = HTTPBearer(auto_error=False)


async def platform(request: Request):
    async with request.app.state.platform() as db:
        yield db


async def catalogue(request: Request):
    async with request.app.state.catalogue() as db:
        yield db


@dataclass(frozen=True)
class Actor:
    id: str
    session_id: str
    full_name: str
    email: str
    mobile: str
    admin_mfa: bool


async def current_actor(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db=Depends(platform),
):
    error = HTTPException(401, "Sign in to continue", headers={"WWW-Authenticate": "Bearer"})
    if not credentials:
        raise error
    try:
        claims = jwt.decode(
            credentials.credentials, request.app.state.config.jwt_secret.get_secret_value(),
            algorithms=["HS256"], issuer="smart-medical-erp", audience="erp-api",
            options={"require": ["sid", "sub", "iat", "exp", "kind"]},
        )
    except jwt.InvalidTokenError:
        raise error from None
    if claims["kind"] != "access" or not isinstance(claims["sid"], str):
        raise error
    pair = (await db.execute(
        select(User, UserSession).join(UserSession, UserSession.user_id == User.id)
        .where(User.id == claims["sub"], UserSession.id == claims["sid"], User.active.is_(True),
               UserSession.revoked_at.is_(None), UserSession.expires_at > now())
    )).one_or_none()
    if pair is None:
        raise error
    user, session = pair
    return Actor(user.id, session.id, user.full_name, user.email, user.mobile, session.admin_mfa_at is not None)


async def optional_actor(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db=Depends(platform),
    request: Request = None,  # type: ignore[assignment]
):
    if not credentials or request is None:
        return None
    try:
        return await current_actor(request=request, credentials=credentials, db=db)
    except HTTPException:
        return None


async def admin(actor: Actor = Depends(current_actor), db=Depends(platform)):
    assignment = await db.get(PlatformAdmin, actor.id)
    if not actor.admin_mfa or not assignment or not assignment.active:
        raise HTTPException(403, "Administrator access required")
    return actor


async def tenant(business_id: str, request: Request, actor: Actor = Depends(current_actor), db=Depends(platform)):
    result = (await db.execute(
        select(TenantRegistry, BusinessMember, Business)
        .join(Business, Business.id == TenantRegistry.business_id)
        .join(BusinessMember, BusinessMember.business_id == Business.id)
        .where(Business.id == business_id, Business.status == "ACTIVE",
               BusinessMember.user_id == actor.id, BusinessMember.active.is_(True))
    )).one_or_none()
    if not result:
        raise HTTPException(404, "Active business not found")
    registry, membership, business = result
    async with request.app.state.tenant_pools.session(registry) as connection:
        yield connection, membership, business


async def limited(request: Request, action: str, identifier: str = "", attempts: int = 10, window: int = 900):
    address = request.client.host if request.client else "unknown"
    redis = request.app.state.redis
    script = """
        local count = redis.call('INCR', KEYS[1])
        if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
        return count
    """
    keys = [(f"erp:rate:{action}:ip:{digest(address)}", attempts * 4)]
    if identifier:
        keys.append((f"erp:rate:{action}:id:{digest(identifier)}", attempts))
    for key, ceiling in keys:
        try:
            count = await redis.eval(script, 1, key, window)
        except Exception:
            raise HTTPException(503, "Authentication is temporarily unavailable") from None
        if count > ceiling:
            raise HTTPException(429, "Too many attempts. Try again later.", headers={"Retry-After": str(window)})
