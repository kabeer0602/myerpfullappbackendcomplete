import argparse
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy.engine import make_url

from app.config import settings

ROOT = Path(__file__).resolve().parents[2]


def migration_config(schema, connection=None):
    config = Config()
    config.set_main_option("script_location", str(ROOT / "migrations" / schema))
    if connection is not None:
        config.attributes["connection"] = connection
    return config


def upgrade(schema, connection):
    config = migration_config(schema, connection)
    command.upgrade(config, "head")
    return ScriptDirectory.from_config(config).get_current_head()


def sync_dsn(dsn):
    url = make_url(dsn)
    if url.get_backend_name() == "mysql":
        return url.set(drivername="mysql+pymysql")
    if url.get_backend_name() == "sqlite":
        return url.set(drivername="sqlite+pysqlite")
    return url


def main():
    import ssl

    from sqlalchemy import create_engine
    from sqlalchemy.pool import NullPool

    parser = argparse.ArgumentParser()
    parser.add_argument("schema", choices=["platform", "catalogue", "tenant"])
    args = parser.parse_args()
    configuration = settings()
    if args.schema == "tenant":
        upgrade_active_tenants(configuration)
        return
    selected = getattr(configuration, f"{args.schema}_dsn").get_secret_value()
    options = {"ssl": ssl.create_default_context(cafile=configuration.mysql_ca)} if configuration.mysql_ca else {}
    engine = create_engine(sync_dsn(selected), poolclass=NullPool, hide_parameters=True, connect_args=options)
    with engine.begin() as connection:
        upgrade(args.schema, connection)


def upgrade_active_tenants(config):
    from sqlalchemy import select, text
    from sqlalchemy.orm import Session
    from app.database.platform import Business, TenantMigration, TenantRegistry
    from app.workers.provision import engine

    if not config.provisioner_dsn:
        raise SystemExit("Set PROVISIONER_DSN to migrate active businesses")
    platform = engine(config.platform_dsn.get_secret_value(), config)
    admin = sync_dsn(config.provisioner_dsn.get_secret_value())
    try:
        with Session(platform) as db:
            registries = db.scalars(select(TenantRegistry).join(Business, Business.id == TenantRegistry.business_id)
                                    .where(Business.status == "ACTIVE")).all()
            for registry in registries:
                migrator = engine(admin.set(database=registry.database_name), config)
                lock = f"erp-provision-{registry.business_id}"
                try:
                    with migrator.connect() as connection:
                        if connection.scalar(text("SELECT GET_LOCK(:name, 30)"), {"name": lock}) != 1:
                            raise SystemExit("Could not acquire a tenant migration lock")
                        try:
                            connection.commit()
                            with connection.begin():
                                revision = upgrade("tenant", connection)
                        finally:
                            connection.execute(text("SELECT RELEASE_LOCK(:name)"), {"name": lock})
                    if db.get(TenantMigration, (registry.business_id, revision)) is None:
                        db.add(TenantMigration(business_id=registry.business_id, revision=revision))
                    registry.revision = revision
                    db.commit()
                finally:
                    migrator.dispose()
    finally:
        platform.dispose()


if __name__ == "__main__":
    main()
