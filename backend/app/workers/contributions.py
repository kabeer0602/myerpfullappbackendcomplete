import asyncio
import logging
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.database.base import now
from app.database.catalogue import Submission
from app.database.platform import Business, TenantRegistry
from app.database.runtime import TenantPools, db_engine
from app.database.tenant import OutboxEvent, Product
from app.modules.medicines.service import duplicate_candidates

log = logging.getLogger(__name__)

async def push(tenant, catalogue, business_id, event_id):
    event = await tenant.scalar(
        select(OutboxEvent).where(OutboxEvent.id == event_id, OutboxEvent.status == "PENDING")
        .with_for_update(skip_locked=True)
    )
    if not event:
        log.debug("Contribution event is unavailable id=%s", event_id)
        return
    try:
        if not await catalogue.get(Submission, event.id):
            catalogue.add(Submission(id=event.id, business_id=business_id, product_id=event.product_id,
                                     identity=event.identity))
        await catalogue.commit()
    except Exception as error:
        await catalogue.rollback()
        log.warning("Contribution delivery failed event_id=%s error_type=%s", event.id, type(error).__name__)
        event.attempts += 1
        event.status = "DEAD" if event.attempts >= 12 else "PENDING"
        if event.status == "DEAD":
            product = await tenant.get(Product, event.product_id)
            if product:
                product.contribution_status = "DELIVERY_FAILED"
        event.available_at = now() + timedelta(seconds=min(3600, 2 ** event.attempts * 10))
    else:
        event.status = "SENT"
    await tenant.commit()


async def detect(db):
    rows = await db.scalars(
        select(Submission).where(Submission.status == "PENDING")
        .order_by(Submission.created_at).limit(50).with_for_update(skip_locked=True)
    )
    for row in rows:
        row.candidates = await duplicate_candidates(db, row.identity)
        row.status = "UNDER_REVIEW"
    await db.commit()


async def link(catalogue, platform, pools):
    result = await catalogue.scalars(
        select(Submission).where(Submission.business_id.is_not(None), Submission.linked_at.is_(None),
                                 Submission.status.in_(("VERIFIED", "DUPLICATE", "REJECTED", "CORRECTION_REQUIRED")))
        .order_by(Submission.created_at).limit(50)
    )
    for row in result:
        tenant = await platform.get(TenantRegistry, row.business_id)
        if not tenant:
            continue
        try:
            async with pools.session(tenant) as database:
                product = await database.scalar(select(Product).where(Product.id == row.product_id).with_for_update())
                if product:
                    existing = None
                    if row.master_medicine_id:
                        existing = await database.scalar(select(Product.id).where(
                            Product.master_medicine_id == row.master_medicine_id, Product.id != product.id
                        ))
                    # Keep both product identities when an existing local product already owns the master ID.
                    if not existing and row.master_medicine_id:
                        product.master_medicine_id = row.master_medicine_id
                    product.contribution_status = "LOCAL_DUPLICATE" if existing else row.status
                await database.commit()
        except Exception as error:
            log.warning("Contribution link failed submission_id=%s error_type=%s", row.id, type(error).__name__)
            continue
        row.linked_at = now()
    await catalogue.commit()


async def process(config, after=None):
    platform_engine = db_engine(config.platform_dsn.get_secret_value(), config, pool_size=1)
    catalogue_engine = db_engine(config.catalogue_dsn.get_secret_value(), config, pool_size=1)
    pools = TenantPools(config)
    try:
        async with (
            async_sessionmaker(platform_engine, expire_on_commit=False)() as platform,
            async_sessionmaker(catalogue_engine, expire_on_commit=False)() as catalogue,
        ):
            query = select(TenantRegistry).join(Business, Business.id == TenantRegistry.business_id).where(
                Business.status == "ACTIVE"
            ).order_by(TenantRegistry.business_id).limit(25)
            if after:
                query = query.where(TenantRegistry.business_id > after)
            registries = list(await platform.scalars(query))
            log.debug("Contribution sweep found %s active tenants", len(registries))
            for registry in registries:
                try:
                    async with pools.session(registry) as db:
                        keys = list(await db.scalars(
                            select(OutboxEvent.id).where(OutboxEvent.status == "PENDING",
                                                         OutboxEvent.available_at <= now()).limit(25)
                        ))
                        log.debug("Contribution sweep found %s pending events business_id=%s",
                                  len(keys), registry.business_id)
                        await db.rollback()
                        for key in keys:
                            await push(db, catalogue, registry.business_id, key)
                except Exception as error:
                    log.warning("Contribution sweep failed business_id=%s error_type=%s",
                                registry.business_id, type(error).__name__)
                    continue
            await detect(catalogue)
            await link(catalogue, platform, pools)
            return registries[-1].business_id if len(registries) == 25 else None
    finally:
        await pools.close()
        await catalogue_engine.dispose()
        await platform_engine.dispose()


def run(config, after=None):
    return asyncio.run(process(config, after))
