"""Generate frozen initial Alembic revisions from the first ORM schema."""
from pathlib import Path
from textwrap import indent

from alembic.autogenerate import produce_migrations, render_python_code
from alembic.migration import MigrationContext
from sqlalchemy import create_engine

from app.database import catalogue, platform, tenant

CATEGORIES = [
    ("pharmacy", "Medical Store / Pharmacy", "मेडिकल स्टोर / फ़ार्मेसी"),
    ("distributor", "Medicine Distributor", "दवा वितरक"),
    ("wholesale", "Pharmaceutical Wholesale Business", "दवा थोक व्यवसाय"),
    ("healthcare", "Healthcare Product Store", "स्वास्थ्य उत्पाद स्टोर"),
    ("equipment", "Surgical and Medical Equipment Store", "सर्जिकल और चिकित्सा उपकरण स्टोर"),
]


def generate():
    for name, base in (("platform", platform.Base), ("catalogue", catalogue.Base), ("tenant", tenant.Base)):
        with create_engine("sqlite://").connect() as connection:
            context = MigrationContext.configure(connection)
            delta = produce_migrations(context, base.metadata)
        up = render_python_code(delta.upgrade_ops)
        down = render_python_code(delta.downgrade_ops)
        prefix = "    # ### end Alembic commands ###"
        if name == "platform":
            categories = [dict(code=code, name=en, name_hi=hi, active=True) for code, en, hi in CATEGORIES]
            seed = """
    categories = sa.table(
        "business_categories", sa.column("code"), sa.column("name"),
        sa.column("name_hi"), sa.column("active"),
    )
    op.bulk_insert(categories, [
""" + "".join(f"        {item!r},\n" for item in categories) + "    ])\n"
            up = up.replace(prefix, seed + prefix)
        if name == "catalogue":
            up = up.replace(prefix, """
    versions = sa.table("catalogue_versions", sa.column("id"), sa.column("version"))
    op.bulk_insert(versions, [{"id": 1, "version": 1}])
""" + prefix)
        out = Path(__file__).parent / "migrations" / name / "versions" / f"{name}_0001_initial.py"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(
            f'"""Initial {name} schema."""\n\nfrom alembic import op\nimport sqlalchemy as sa\nfrom sqlalchemy.dialects import mysql\n\n'
            f'revision = "{name}_0001"\ndown_revision = None\n\n\ndef upgrade():\n{up}\n\n'
            f'\ndef downgrade():\n{down}\n',
            encoding="utf-8",
        )


if __name__ == "__main__":
    generate()
