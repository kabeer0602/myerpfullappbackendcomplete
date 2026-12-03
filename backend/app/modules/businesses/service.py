from fastapi import HTTPException
from sqlalchemy import select

from app.database.platform import Business, BusinessCategory, BusinessMember
from app.database.tenant import Branch, BranchAssignment, RolePermission, StaffProfile
from app.modules.businesses.categories import workspace_profile

MODES = [
    {"code": "RETAIL", "name": "Retail", "name_hi": "खुदरा"},
    {"code": "WHOLESALE", "name": "Wholesale", "name_hi": "थोक"},
    {"code": "BOTH", "name": "Retail + Wholesale", "name_hi": "खुदरा और थोक"},
]

PERMISSIONS = {
    "owner": ("branches.view", "branches.create", "products.view", "products.create", "inventory.view",
              "inventory.manage", "purchases.view", "purchases.create", "sales.create", "sales.view", "sales.refund", "sales.reports"),
    "branch_manager": ("branches.view", "products.view", "products.create", "inventory.view", "inventory.manage",
                       "purchases.view", "purchases.create", "sales.create", "sales.view", "sales.refund", "sales.reports"),
    "pharmacist": ("branches.view", "products.view", "inventory.view", "sales.create", "sales.view"),
    "cashier": ("branches.view", "products.view", "inventory.view", "sales.create", "sales.view"),
    "inventory_manager": ("branches.view", "products.view", "products.create", "inventory.view", "inventory.manage",
                          "purchases.view", "purchases.create"),
    "accountant": ("branches.view", "purchases.view", "sales.view", "sales.reports"),
    "custom": (),
}


async def category_or_error(db, code):
    category = await db.get(BusinessCategory, code)
    if not category or not category.active:
        raise HTTPException(422, "Choose an active business category")
    return category


async def owned_business(db, actor_id, business_id):
    result = await db.scalar(
        select(Business).join(BusinessMember, BusinessMember.business_id == Business.id)
        .where(Business.id == business_id, BusinessMember.user_id == actor_id,
               BusinessMember.owner.is_(True), BusinessMember.active.is_(True)).with_for_update()
    )
    if result is None:
        raise HTTPException(404, "Business not found")
    return result


def business_view(business, member=None):
    response = {
        "id": business.id,
        "name": business.name,
        "category_code": business.category_code,
        "business_type": business.business_type,
        "status": business.status,
        "plan_code": business.plan_code,
        "subscription_status": business.subscription_status,
        "subscription_expires_at": (
            business.subscription_expires_at.isoformat() + "Z"
            if business.subscription_expires_at
            else None
        ),
        "workspace": workspace_profile(business.category_code).view(),
    }
    if member and member.owner:
        response["registration"] = business.registration
    return response


def branch_view(branch, permissions=()):
    return {"id": branch.id, "name": branch.name, "code": branch.code, "address": branch.address,
            "permissions": sorted(permissions)}


async def can(db, user_id, permission):
    return await db.scalar(
        select(StaffProfile.user_id).join(RolePermission, RolePermission.role_code == StaffProfile.role_code)
        .where(StaffProfile.user_id == user_id, StaffProfile.active.is_(True),
               RolePermission.permission_code == permission)
    ) is not None


async def permissions_for(db, user_id):
    return set(await db.scalars(
        select(RolePermission.permission_code).join(
            StaffProfile, StaffProfile.role_code == RolePermission.role_code,
        ).where(StaffProfile.user_id == user_id, StaffProfile.active.is_(True))
    ))


async def authorized_branch(db, membership, actor_id, branch_id, permission):
    if not await can(db, actor_id, permission):
        raise HTTPException(403, "You do not have permission for this action")
    branch = await db.get(Branch, branch_id)
    if not branch or not branch.active or (
        not membership.owner and not await db.get(BranchAssignment, (actor_id, branch_id))
    ):
        raise HTTPException(404, "Branch not found")
    return branch
