from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import EmailStr, Field
from sqlalchemy import delete, select

from app.database.platform import BusinessMember, PlatformAudit, User
from app.database.tenant import Branch, BranchAssignment, StaffProfile
from app.dependencies import Actor, current_actor, platform, tenant
from app.modules.auth.schemas import Input
from app.modules.businesses.service import owned_business

router = APIRouter(prefix="/businesses/{business_id}/staff", tags=["Staff"])


class StaffAssignment(Input):
    email: EmailStr
    role: Literal["branch_manager", "pharmacist", "cashier", "inventory_manager", "accountant", "custom"]
    branch_ids: set[UUID] = Field(min_length=1, max_length=50)


@router.get("")
async def staff_list(actor: Actor = Depends(current_actor), platform_db=Depends(platform), context=Depends(tenant)):
    db, membership, business = context
    if not membership.owner:
        raise HTTPException(403, "Business owner access required")
    users = list((await platform_db.execute(
        select(User.id, User.full_name, User.email).join(BusinessMember, User.id == BusinessMember.user_id)
        .where(BusinessMember.business_id == business.id, BusinessMember.active.is_(True), BusinessMember.owner.is_(False))
        .order_by(User.email).limit(100)
    )).all())
    ids = [row.id for row in users]
    profiles = {profile.user_id: profile for profile in await db.scalars(
        select(StaffProfile).where(StaffProfile.user_id.in_(ids), StaffProfile.active.is_(True))
    )}
    branches = {user_id: [] for user_id in ids}
    for user_id, branch_id in (await db.execute(
        select(BranchAssignment.user_id, BranchAssignment.branch_id).where(BranchAssignment.user_id.in_(ids))
    )):
        branches[user_id].append(branch_id)
    return [{"id": row.id, "name": row.full_name, "email": row.email, "role": profiles[row.id].role_code,
             "branch_ids": branches[row.id]} for row in users if row.id in profiles]


@router.put("")
async def assign_staff(data: StaffAssignment, actor: Actor = Depends(current_actor),
                       platform_db=Depends(platform), context=Depends(tenant)):
    db, membership, business = context
    if not membership.owner:
        raise HTTPException(403, "Business owner access required")
    await owned_business(platform_db, actor.id, business.id)
    user = await platform_db.scalar(select(User).where(
        User.email == str(data.email).casefold(), User.active.is_(True),
        User.email_verified_at.is_not(None), User.mobile_verified_at.is_not(None),
    ))
    if not user:
        raise HTTPException(422, "A verified account is required for staff access")
    member = await platform_db.get(BusinessMember, (business.id, user.id))
    if member and member.owner:
        raise HTTPException(409, "The owner's role cannot be changed here")
    requested = {str(branch_id) for branch_id in data.branch_ids}
    found = set(await db.scalars(select(Branch.id).where(Branch.id.in_(requested), Branch.active.is_(True))))
    if found != requested:
        raise HTTPException(422, "Each assigned branch must belong to the business and be active")
    await db.merge(StaffProfile(user_id=user.id, role_code=data.role, active=True))
    await db.flush()
    await db.execute(delete(BranchAssignment).where(BranchAssignment.user_id == user.id))
    for branch_id in sorted(requested):
        db.add(BranchAssignment(user_id=user.id, branch_id=branch_id))
    await db.commit()
    await platform_db.merge(BusinessMember(business_id=business.id, user_id=user.id, owner=False, active=True))
    platform_db.add(PlatformAudit(actor_id=actor.id, subject_id=user.id, action="staff_assignments_changed"))
    await platform_db.commit()
    return {"id": user.id, "name": user.full_name, "email": user.email, "role": data.role, "branch_ids": sorted(requested)}


@router.delete("/{user_id}", status_code=204)
async def remove_staff(user_id: UUID, actor: Actor = Depends(current_actor),
                       platform_db=Depends(platform), context=Depends(tenant)):
    _, membership, business = context
    if not membership.owner:
        raise HTTPException(403, "Business owner access required")
    await owned_business(platform_db, actor.id, business.id)
    member = await platform_db.get(BusinessMember, (business.id, str(user_id)))
    if not member or member.owner:
        raise HTTPException(404, "Staff member not found")
    member.active = False
    platform_db.add(PlatformAudit(actor_id=actor.id, subject_id=member.user_id, action="staff_access_revoked"))
    await platform_db.commit()
