import asyncio
import ssl
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass

from cryptography.fernet import Fernet
from fastapi import HTTPException
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import AsyncEngine, async_sessionmaker, create_async_engine

from app.config import Settings
from app.database.platform import TenantRegistry


def db_engine(dsn, config: Settings, pool_size=4):
    options = {}
    if not str(dsn).startswith("sqlite"):
        options.update(pool_size=pool_size, max_overflow=0, pool_recycle=300, pool_timeout=6)
        if config.mysql_ca:
            options["connect_args"] = {"ssl": ssl.create_default_context(cafile=config.mysql_ca)}
    return create_async_engine(dsn, pool_pre_ping=True, hide_parameters=True, **options)


def tenant_dsn(registry: TenantRegistry, config: Settings, driver="asyncmy"):
    fernet = Fernet(config.tenant_key.get_secret_value().encode())
    password = fernet.decrypt(registry.credential.encode()).decode()
    return URL.create(
        f"mysql+{driver}", registry.database_user, password, registry.host,
        registry.port, registry.database_name, {"charset": "utf8mb4"},
    )


@dataclass
class Pool:
    engine: AsyncEngine
    touched: float
    users: int = 0


class TenantPools:
    def __init__(self, config: Settings):
        self.config = config
        self.items: dict[URL, Pool] = {}
        self.lock = asyncio.Lock()

    async def prune(self, make_room=False):
        current = time.monotonic()
        for key, pool in sorted(self.items.items(), key=lambda pair: pair[1].touched):
            expired = current - pool.touched >= self.config.tenant_pool_idle_seconds
            if not pool.users and (expired or (make_room and len(self.items) >= self.config.tenant_pool_limit)):
                await pool.engine.dispose()
                del self.items[key]

    @asynccontextmanager
    async def session(self, registry):
        key = tenant_dsn(registry, self.config)
        async with self.lock:
            if key not in self.items:
                await self.prune(make_room=True)
                if len(self.items) >= self.config.tenant_pool_limit:
                    raise HTTPException(503, "Tenant connection capacity is temporarily busy")
                self.items[key] = Pool(db_engine(key, self.config, pool_size=1), time.monotonic())
            pool = self.items[key]
            pool.users += 1
        try:
            async with async_sessionmaker(pool.engine, expire_on_commit=False)() as session:
                yield session
        finally:
            async with self.lock:
                pool.users -= 1
                pool.touched = time.monotonic()

    async def sweep(self):
        while True:
            await asyncio.sleep(min(self.config.tenant_pool_idle_seconds, 60))
            async with self.lock:
                await self.prune()

    async def close(self):
        async with self.lock:
            for pool in self.items.values():
                await pool.engine.dispose()
            self.items.clear()
