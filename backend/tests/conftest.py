import os
import secrets
from collections import Counter
from pathlib import Path

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

from app.config import Settings
from app.database.migrate import sync_dsn, upgrade
from app.main import create_app


class Mailbox:
    def __init__(self):
        self.messages = {}

    async def send(self, channel, to, code, purpose):
        self.messages[to, purpose] = code


class TestRedis:
    def __init__(self):
        self.counts = Counter()
        self.cache = {}

    async def eval(self, script, count, key, seconds):
        self.counts[key] += 1
        return self.counts[key]

    async def ping(self):
        return True

    async def get(self, key):
        return self.cache.get(key)

    async def set(self, key, value, *, ex):
        self.cache[key] = value

    async def aclose(self):
        return None


def app_config(platform, catalogue, provisioner=None):
    return Settings(
        app_env="testing",
        platform_dsn=platform,
        catalogue_dsn=catalogue,
        provisioner_dsn=provisioner,
        jwt_secret=secrets.token_urlsafe(40),
        otp_secret=secrets.token_urlsafe(40),
        tenant_key=Fernet.generate_key().decode(),
    )


def migrate(dsn, schema):
    connection = create_engine(sync_dsn(dsn), poolclass=NullPool, hide_parameters=True)
    try:
        with connection.begin() as db:
            upgrade(schema, db)
    finally:
        connection.dispose()


@pytest.fixture
def auth_app(tmp_path: Path):
    for schema in ("platform", "catalogue"):
        migrate("sqlite:///" + (tmp_path / f"{schema}.db").as_posix(), schema)
    config = app_config(
        "sqlite+aiosqlite:///" + (tmp_path / "platform.db").as_posix(),
        "sqlite+aiosqlite:///" + (tmp_path / "catalogue.db").as_posix(),
    )
    mailbox = Mailbox()
    with TestClient(create_app(config, delivery=mailbox, redis=TestRedis())) as client:
        yield client, mailbox, config


@pytest.fixture
def mysql_app():
    source = os.environ.get("ERP_TEST_MYSQL")
    if not source:
        pytest.skip("Configure ERP_TEST_MYSQL for a disposable MySQL 8.4 instance")
    url = make_url(source).set(database=None, drivername="mysql+pymysql")
    token = secrets.token_hex(5)
    platform = f"erp_test_platform_{token}"
    catalogue = f"erp_test_catalogue_{token}"
    provisioner = f"erp_test_provisioner_{token}"
    runtime = f"erp_test_runtime_{token}"
    runtime_password = secrets.token_urlsafe(24)
    provision_password = secrets.token_urlsafe(24)
    engine = create_engine(url, poolclass=NullPool, hide_parameters=True)
    platform_dsn = url.set(database=platform).render_as_string(hide_password=False)
    catalogue_dsn = url.set(database=catalogue).render_as_string(hide_password=False)
    with engine.begin() as db:
        assert db.scalar(text("SELECT VERSION()")).startswith("8.4.")
        for name in (platform, catalogue):
            db.execute(text(f"CREATE DATABASE `{name}` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci"))
        db.execute(text(f"CREATE USER '{runtime}'@'%' IDENTIFIED BY :password"), {"password": runtime_password})
        db.execute(text(f"CREATE USER '{provisioner}'@'%' IDENTIFIED BY :password"), {"password": provision_password})
        for name in (platform, catalogue):
            pattern = name.replace("_", r"\_")
            db.execute(text(f"GRANT SELECT, INSERT, UPDATE, DELETE ON `{pattern}`.* TO '{runtime}'@'%'"))
        db.execute(text(f"GRANT CREATE USER ON *.* TO '{provisioner}'@'%'"))
        db.execute(text(f"GRANT CREATE, ALTER, DROP, INDEX, REFERENCES, SELECT, INSERT, UPDATE, DELETE "
                        f"ON `medical\\_tenant\\_%`.* TO '{provisioner}'@'%' WITH GRANT OPTION"))
    migrate(platform_dsn, "platform")
    migrate(catalogue_dsn, "catalogue")
    runtime_url = url.set(drivername="mysql+asyncmy", username=runtime, password=runtime_password)
    admin_url = url.set(drivername="mysql+asyncmy", username=provisioner, password=provision_password)
    config = app_config(
        runtime_url.set(database=platform).render_as_string(hide_password=False),
        runtime_url.set(database=catalogue).render_as_string(hide_password=False),
        admin_url.render_as_string(hide_password=False),
    )
    mailbox = Mailbox()
    with TestClient(create_app(config, delivery=mailbox, redis=TestRedis())) as client:
        yield client, mailbox, config, url
