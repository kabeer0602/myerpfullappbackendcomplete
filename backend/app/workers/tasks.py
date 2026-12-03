from celery import Celery

from app.config import settings
from app.workers import contributions, provision

config = settings()
celery = Celery("erp", broker=config.broker_url.get_secret_value())
celery.conf.update(
    task_ignore_result=True,
    task_serializer="json",
    accept_content=["json"],
    worker_prefetch_multiplier=1,
    task_routes={"tenant.*": {"queue": "provisioning"}, "catalogue.*": {"queue": "catalogue"}},
    beat_schedule={
        "provisioning-sweep": {"task": "tenant.sweep", "schedule": 5.0},
        "catalogue-sweep": {"task": "catalogue.sweep", "schedule": 15.0},
    },
)


@celery.task(name="tenant.sweep")
def sweep_provisioning():
    for business_id in provision.pending_ids(config):
        provision_tenant.delay(business_id)


@celery.task(name="tenant.provision", acks_late=True)
def provision_tenant(business_id):
    provision.provision(config, business_id)


@celery.task(name="catalogue.sweep")
def sweep_contributions(after=None):
    next_page = contributions.run(config, after)
    if next_page:
        sweep_contributions.delay(next_page)
