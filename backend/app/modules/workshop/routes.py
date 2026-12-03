from datetime import timedelta
from hashlib import sha256
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy import case, func, or_, select
from sqlalchemy.exc import IntegrityError

from app.database.tenant import IdempotencyRecord, Sale, WorkshopJob
from app.dependencies import Actor, current_actor, tenant
from app.modules.businesses.service import authorized_branch
from app.modules.inventory.routes import receipt
from app.modules.inventory.schemas import today_india
from app.modules.workshop.schemas import JobInput, StatusInput, VehicleType

router = APIRouter(prefix="/businesses/{business_id}", tags=["Workshop jobs"])


async def garage_access(context, actor, branch_id, permission):
    db, member, business = context
    if business.category_code != "garage":
        raise HTTPException(404, "Workshop jobs are unavailable for this business")
    await authorized_branch(db, member, actor.id, str(branch_id), permission)
    return db


async def job_at_branch(db, branch_id, job_id, *, lock=False):
    query = select(WorkshopJob).where(WorkshopJob.id == str(job_id), WorkshopJob.branch_id == str(branch_id))
    job = await db.scalar(query.with_for_update() if lock else query)
    if not job:
        raise HTTPException(404, "Workshop job not found")
    return job


def job_vehicle(job):
    return {"type": job.vehicle_type, "number": job.vehicle_number, "model": job.vehicle_model}


def job_view(job, bill_id=None):
    return {"id": job.id, "job_number": "JB-" + job.id[-6:].upper(), "title": job.title, "status": job.status,
            "customer": job.customer, "customer_mobile": job.customer_mobile, "vehicle": job_vehicle(job),
            "scheduled_on": job.scheduled_on, "next_service_on": job.next_service_on, "notes": job.notes,
            "created_at": job.created_at.isoformat() + "Z", "bill_id": bill_id}


@router.get("/workshop/jobs")
async def jobs(branch_id: UUID, vehicle_type: VehicleType | None = None,
               tab: Literal["all", "active", "pickup", "due", "overdue"] = "all", q: str = Query("", max_length=160),
               offset: int = Query(0, ge=0), limit: int = Query(30, ge=1, le=100),
               actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db = await garage_access(context, actor, branch_id, "sales.view")
    today = today_india()
    active = WorkshopJob.status.in_(("OPEN", "IN_PROGRESS"))
    pickup = WorkshopJob.status == "READY"
    overdue = active & (WorkshopJob.scheduled_on < today)
    due = or_(active & (WorkshopJob.scheduled_on == today),
              (WorkshopJob.status == "COMPLETED") & (WorkshopJob.next_service_on <= today + timedelta(days=1)))
    scope = [WorkshopJob.branch_id == str(branch_id)]
    if vehicle_type:
        scope.append(WorkshopJob.vehicle_type == vehicle_type)
    counts = (await db.execute(select(
        func.count(case((active, 1))), func.count(case((pickup, 1))),
        func.count(case((due, 1))), func.count(case((overdue, 1))),
    ).where(*scope))).one()
    filters = {"active": active, "pickup": pickup, "due": due, "overdue": overdue}
    if tab != "all":
        scope.append(filters[tab])
    if term := q.strip():
        scope.append(or_(WorkshopJob.title.icontains(term, autoescape=True),
                         WorkshopJob.customer.icontains(term, autoescape=True),
                         WorkshopJob.customer_mobile.icontains(term, autoescape=True),
                         func.replace(WorkshopJob.vehicle_number, " ", "").icontains("".join(term.split()), autoescape=True),
                         WorkshopJob.id.iendswith(term.removeprefix("JB-"), autoescape=True)))
    rows = await db.execute(select(WorkshopJob, Sale.id).outerjoin(Sale, Sale.workshop_job_id == WorkshopJob.id)
                            .where(*scope).order_by(WorkshopJob.scheduled_on.desc(), WorkshopJob.created_at.desc(), WorkshopJob.id)
                            .offset(offset).limit(limit))
    return {"items": [job_view(row, bill_id) for row, bill_id in rows],
            **dict(zip(("active", "pickup", "due", "overdue"), counts))}


@router.post("/workshop/jobs", status_code=201)
async def create_job(data: JobInput, idempotency_key: UUID = Header(alias="Idempotency-Key"),
                     actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db = await garage_access(context, actor, data.branch_id, "sales.create")
    operation, key = "workshop.job", str(idempotency_key)
    digest = sha256(data.model_dump_json().encode()).hexdigest()
    previous = await receipt(db, actor.id, operation, key, digest)
    if previous:
        return job_view(await db.get(WorkshopJob, previous.result_id))
    job = WorkshopJob(
        branch_id=str(data.branch_id), title=data.title, customer=data.customer, customer_mobile=data.customer_mobile,
        vehicle_type=data.vehicle.type, vehicle_number=data.vehicle.number, vehicle_model=data.vehicle.model.strip(),
        scheduled_on=data.scheduled_on, next_service_on=data.next_service_on, notes=data.notes.strip(),
        created_by=actor.id, status="OPEN",
    )
    db.add(job)
    try:
        await db.flush()
        db.add(IdempotencyRecord(actor_id=actor.id, operation=operation, request_key=key, payload_hash=digest, result_id=job.id))
        await db.commit()
    except IntegrityError:
        await db.rollback()
        previous = await receipt(db, actor.id, operation, key, digest)
        if previous:
            return job_view(await db.get(WorkshopJob, previous.result_id))
        raise HTTPException(409, "The job changed concurrently") from None
    return job_view(job)


@router.get("/workshop/jobs/{job_id}")
async def job_detail(job_id: UUID, branch_id: UUID, actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db = await garage_access(context, actor, branch_id, "sales.view")
    job = await job_at_branch(db, branch_id, job_id)
    bill = await db.scalar(select(Sale.id).where(Sale.workshop_job_id == job.id))
    return job_view(job, bill)


@router.patch("/workshop/jobs/{job_id}")
async def change_status(job_id: UUID, branch_id: UUID, data: StatusInput,
                        actor: Actor = Depends(current_actor), context=Depends(tenant)):
    db = await garage_access(context, actor, branch_id, "sales.create")
    job = await job_at_branch(db, branch_id, job_id, lock=True)
    if job.status == data.status:
        return job_view(job)
    if job.status in ("COMPLETED", "CANCELLED"):
        raise HTTPException(409, "Completed and cancelled jobs cannot be changed")
    job.status = data.status
    await db.commit()
    return job_view(job)
