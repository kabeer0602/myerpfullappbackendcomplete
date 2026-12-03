import asyncio

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.database.base import now
from app.database.platform import Business, BusinessMember, PlatformAudit, RefreshToken, User, UserSession
from app.dependencies import Actor, current_actor, limited, platform
from app.modules.auth import schemas
from app.modules.auth.security import DUMMY_HASH, create_session, digest, issue_tokens, matches_password, passwords
from app.modules.auth.service import consume_challenge, deliver, identity_filter, prepare_challenge, revoke_sessions
from app.modules.businesses.service import category_or_error

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/signup", status_code=201)
async def signup(data: schemas.Signup, request: Request, db=Depends(platform)):
    email = str(data.email).casefold()
    await limited(request, "signup", email, attempts=5)
    if data.category_code:
        await category_or_error(db, data.category_code)
    password_hash = await asyncio.to_thread(passwords.hash, data.password)
    user = User(full_name=data.full_name, email=email, mobile=data.mobile, password_hash=password_hash)
    db.add(user)
    try:
        await db.flush()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "An account already exists for this email or mobile") from None
    if data.category_code:
        registration = {"name": data.business_name, "category_code": data.category_code,
                        "owner_name": data.full_name, "email": email, "mobile": user.mobile}
        business = Business(name=data.business_name, category_code=data.category_code, registration=registration)
        db.add(business)
        await db.flush()
        db.add(BusinessMember(business_id=business.id, user_id=user.id, owner=True))
    config = request.app.state.config
    messages = [
        await prepare_challenge(db, config, user, "verify_email", email),
        await prepare_challenge(db, config, user, "verify_mobile", user.mobile),
    ]
    await db.commit()
    await deliver(request.app.state.delivery, messages)
    return {"email": email, "mobile": user.mobile, "verification_required": True}


@router.post("/challenges", status_code=202)
async def challenge(data: schemas.Challenge, request: Request, db=Depends(platform)):
    await limited(request, "challenge", data.identifier, attempts=6)
    user = await db.scalar(select(User).where(identity_filter(data.identifier)).with_for_update())
    applicable = user and user.active and {
        "verify_email": not user.email_verified_at and data.identifier == user.email,
        "verify_mobile": not user.mobile_verified_at and data.identifier == user.mobile,
        "mobile_login": user.mobile_verified_at and user.email_verified_at and data.identifier == user.mobile,
        "reset_password": (data.identifier == user.email and user.email_verified_at)
        or (data.identifier == user.mobile and user.mobile_verified_at),
    }[data.purpose]
    message = None
    if applicable:
        message = await prepare_challenge(db, request.app.state.config, user, data.purpose, data.identifier)
    await db.commit()
    if message:
        await deliver(request.app.state.delivery, [message])
    return {"accepted": True}


@router.post("/verify")
async def verify(data: schemas.Verify, request: Request, db=Depends(platform)):
    await limited(request, "verify", data.identifier, attempts=12)
    user = await consume_challenge(db, request.app.state.config, data)
    if not user:
        await db.commit()
        raise HTTPException(400, "Invalid or expired verification code")
    if data.purpose == "verify_email":
        user.email_verified_at = now()
    if data.purpose == "verify_mobile":
        user.mobile_verified_at = now()
    result = {"verified": True}
    if data.purpose == "mobile_login":
        if not user.email_verified_at or not user.mobile_verified_at:
            raise HTTPException(403, "Verify your email and mobile before signing in")
        result = await create_session(db, user, data.device_name, request.app.state.config)
    await db.commit()
    return result


@router.post("/login", response_model=schemas.Tokens)
async def login(data: schemas.PasswordLogin, request: Request, db=Depends(platform)):
    await limited(request, "login", data.identifier)
    user = await db.scalar(select(User).where(identity_filter(data.identifier)).with_for_update())
    password_hash = user.password_hash if user else DUMMY_HASH
    valid = await asyncio.to_thread(matches_password, password_hash, data.password)
    if not user or not valid or not user.active:
        if user and user.active:
            db.add(PlatformAudit(actor_id=user.id, action="login_failed"))
            await db.commit()
        raise HTTPException(401, "Invalid sign-in details")
    if not user.email_verified_at or not user.mobile_verified_at:
        raise HTTPException(403, "Verify both your email and mobile before signing in")
    if passwords.check_needs_rehash(user.password_hash):
        user.password_hash = await asyncio.to_thread(passwords.hash, data.password)
    known_device = await db.scalar(
        select(UserSession.id).where(UserSession.user_id == user.id, UserSession.device_name == data.device_name).limit(1)
    )
    if known_device is None:
        db.add(PlatformAudit(actor_id=user.id, action="login_new_device_name"))
    result = await create_session(db, user, data.device_name, request.app.state.config)
    db.add(PlatformAudit(actor_id=user.id, action="login_succeeded"))
    await db.commit()
    return result


@router.post("/reset-password", status_code=204)
async def reset_password(data: schemas.ResetPassword, request: Request, db=Depends(platform)):
    await limited(request, "reset", data.identifier, attempts=8)
    user = await consume_challenge(db, request.app.state.config, data)
    if not user:
        await db.commit()
        raise HTTPException(400, "Invalid or expired recovery code")
    user.password_hash = await asyncio.to_thread(passwords.hash, data.password)
    await revoke_sessions(db, user.id, "password_reset")
    await db.commit()
    return Response(status_code=204)


@router.post("/refresh", response_model=schemas.Tokens)
async def refresh(data: schemas.Refresh, request: Request, db=Depends(platform)):
    await limited(request, "refresh", attempts=45)
    key = digest(data.refresh_token)
    session_id = await db.scalar(select(RefreshToken.session_id).where(RefreshToken.digest == key))
    if not session_id:
        raise HTTPException(401, "Invalid session")
    user_id = await db.scalar(select(UserSession.user_id).where(UserSession.id == session_id))
    user = await db.scalar(select(User).where(User.id == user_id).with_for_update())
    session = await db.scalar(select(UserSession).where(UserSession.id == session_id).with_for_update())
    previous = await db.scalar(select(RefreshToken).where(RefreshToken.digest == key).with_for_update())
    if not user or not user.active or not session or session.revoked_at or session.expires_at <= now():
        raise HTTPException(401, "Invalid session")
    if previous.consumed_at:
        session.revoked_at = now()
        db.add(PlatformAudit(actor_id=user.id, subject_id=session.id, action="refresh_reuse_detected"))
        await db.commit()
        raise HTTPException(401, "Invalid session")
    previous.consumed_at = now()
    session.last_used_at = now()
    result = issue_tokens(db, user, session, request.app.state.config)
    await db.commit()
    return result


@router.get("/me")
async def me(actor: Actor = Depends(current_actor)):
    return {"id": actor.id, "full_name": actor.full_name, "email": actor.email, "mobile": actor.mobile}


@router.post("/deactivate", status_code=204)
async def deactivate(data: schemas.Deactivation, request: Request,
                     actor: Actor = Depends(current_actor), db=Depends(platform)):
    await limited(request, "deactivate", actor.id, attempts=5)
    user = await db.scalar(select(User).where(User.id == actor.id).with_for_update())
    if not user or not user.active or not await asyncio.to_thread(matches_password, user.password_hash, data.password):
        raise HTTPException(403, "Invalid password")
    user.active = False
    await revoke_sessions(db, user.id, "account_deactivated")
    await db.commit()
    return Response(status_code=204)


@router.get("/sessions")
async def sessions(actor: Actor = Depends(current_actor), db=Depends(platform)):
    rows = await db.scalars(
        select(UserSession).where(UserSession.user_id == actor.id, UserSession.revoked_at.is_(None),
                                  UserSession.expires_at > now()).order_by(UserSession.last_used_at.desc()).limit(100)
    )
    return [{"id": row.id, "device_name": row.device_name, "created_at": row.created_at,
             "last_used_at": row.last_used_at, "current": row.id == actor.session_id} for row in rows]


@router.delete("/sessions/{session_id}", status_code=204)
async def revoke_session(session_id: str, actor: Actor = Depends(current_actor), db=Depends(platform)):
    target_id = actor.session_id if session_id == "current" else session_id
    result = await db.execute(
        update(UserSession).where(UserSession.id == target_id, UserSession.user_id == actor.id,
                                  UserSession.revoked_at.is_(None)).values(revoked_at=now())
    )
    if not result.rowcount:
        raise HTTPException(404, "Session not found")
    db.add(PlatformAudit(actor_id=actor.id, action="session_revoked", subject_id=target_id))
    await db.commit()
    return Response(status_code=204)


@router.delete("/sessions", status_code=204)
async def revoke_all(actor: Actor = Depends(current_actor), db=Depends(platform)):
    await revoke_sessions(db, actor.id, "sessions_revoked")
    await db.commit()
    return Response(status_code=204)
