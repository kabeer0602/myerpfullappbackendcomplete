import asyncio
import re
from contextlib import asynccontextmanager, suppress
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.config import settings
from app.database.runtime import TenantPools, db_engine
from app.modules.admin.routes import router as admin_router
from app.modules.auth.provider import Delivery
from app.modules.auth.routes import router as auth_router
from app.modules.businesses.routes import router as business_router
from app.modules.businesses.staff import router as staff_router
from app.modules.inventory.routes import router as inventory_router
from app.modules.medicines.routes import router as medicine_router
from app.modules.payments.routes import (
    plans_router,
    public_router as payment_public_router,
    router as payment_router,
)
from app.modules.purchases.routes import router as purchase_router
from app.modules.sales.routes import router as sales_router
from app.modules.sales.settings import router as medical_settings_router
from app.modules.workshop.routes import router as workshop_router


def create_app(config=None, delivery=None, redis=None):
    config = config or settings()

    @asynccontextmanager
    async def lifespan(app):
        platform = db_engine(config.platform_dsn.get_secret_value(), config)
        catalogue = db_engine(config.catalogue_dsn.get_secret_value(), config)
        app.state.platform = async_sessionmaker(platform, expire_on_commit=False)
        app.state.catalogue = async_sessionmaker(catalogue, expire_on_commit=False)
        app.state.config = config
        app.state.redis = redis if redis is not None else Redis.from_url(config.redis_url.get_secret_value())
        app.state.delivery = delivery if delivery is not None else Delivery(config)
        app.state.tenant_pools = TenantPools(config)
        sweep = asyncio.create_task(app.state.tenant_pools.sweep())
        try:
            yield
        finally:
            sweep.cancel()
            with suppress(asyncio.CancelledError):
                await sweep
            await app.state.tenant_pools.close()
            await app.state.redis.aclose()
            await platform.dispose()
            await catalogue.dispose()

    app = FastAPI(title="My ERP", version="3.0.0", lifespan=lifespan)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=config.trusted_hosts)
    if config.cors_origins:
        app.add_middleware(
            CORSMiddleware, allow_origins=config.cors_origins, allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
            allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Request-ID"],
        )

    @app.middleware("http")
    async def request_headers(request: Request, call_next):
        supplied = request.headers.get("X-Request-ID", "")
        request_id = supplied if re.fullmatch(r"[A-Za-z0-9_-]{1,80}", supplied) else str(uuid4())
        response = await call_next(request)
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, error: RequestValidationError):
        messages = [{"loc": item["loc"], "type": item["type"], "msg": item["msg"]} for item in error.errors()]
        return JSONResponse({"detail": messages}, status_code=422)

    @app.exception_handler(SQLAlchemyError)
    async def database_unavailable(request: Request, error: SQLAlchemyError):
        return JSONResponse({"detail": "Database operation unavailable"}, status_code=503)

    @app.get("/health/live", tags=["Health"])
    async def live():
        return {"status": "ok"}

    @app.get("/health/ready", tags=["Health"])
    async def ready(request: Request):
        try:
            for factory in (request.app.state.platform, request.app.state.catalogue):
                async with factory() as db:
                    await db.execute(text("SELECT 1"))
            await request.app.state.redis.ping()
        except Exception:
            return JSONResponse({"status": "unavailable"}, status_code=503)
        return {"status": "ready"}

    app.include_router(payment_public_router, prefix="/api")
    for router in (auth_router, business_router, staff_router, medicine_router, inventory_router, purchase_router,
                   sales_router, medical_settings_router, workshop_router, admin_router, plans_router, payment_router):
        app.include_router(router, prefix="/api/v1")
    if config.user_web_dir:
        app.mount("/", StaticFiles(directory=config.user_web_dir, html=True), name="user-web")
    return app
