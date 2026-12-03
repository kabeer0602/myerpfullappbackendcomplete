from datetime import datetime

from sqlalchemy import Boolean, ForeignKey, Index, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column as col

from .base import CatalogueBase as Base, now, uid


class CatalogueVersion(Base):
    __tablename__ = "catalogue_versions"

    id: Mapped[int] = col(Integer, primary_key=True, autoincrement=False)
    version: Mapped[int] = col(Integer)


class DataSource(Base):
    __tablename__ = "medicine_data_sources"

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    name: Mapped[str] = col(String(120), unique=True)
    reference: Mapped[str] = col(String(500))
    permission_reference: Mapped[str] = col(String(500))
    enabled: Mapped[bool] = col(Boolean, default=True)


class Medicine(Base):
    __tablename__ = "medicine_products"
    __table_args__ = (Index("ix_medicine_search_text", "search_text", mysql_prefix="FULLTEXT"),)

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    name: Mapped[str] = col(String(160))
    search_name: Mapped[str] = col(String(200), index=True)
    search_manufacturer: Mapped[str | None] = col(String(160), index=True)
    search_text: Mapped[str] = col(Text)
    barcode: Mapped[str | None] = col(String(32), unique=True)
    fingerprint: Mapped[str] = col(String(64), unique=True)
    identity: Mapped[dict] = col(JSON)
    source_id: Mapped[str] = col(ForeignKey("medicine_data_sources.id"))
    source_reference: Mapped[str] = col(String(500))
    verified_at: Mapped[datetime] = col(default=now)


class Submission(Base):
    __tablename__ = "medicine_submissions"
    __table_args__ = (
        Index("ix_submission_status_created", "status", "created_at"),
        Index("ix_submission_origin", "business_id", "product_id"),
    )

    id: Mapped[str] = col(String(36), primary_key=True)
    business_id: Mapped[str | None] = col(String(36))
    product_id: Mapped[str | None] = col(String(36))
    identity: Mapped[dict] = col(JSON)
    status: Mapped[str] = col(String(24), default="PENDING")
    candidates: Mapped[list] = col(JSON, default=list)
    master_medicine_id: Mapped[str | None] = col(ForeignKey("medicine_products.id"))
    source_id: Mapped[str | None] = col(ForeignKey("medicine_data_sources.id"))
    source_reference: Mapped[str | None] = col(String(500))
    created_at: Mapped[datetime] = col(default=now)
    linked_at: Mapped[datetime | None]


class Verification(Base):
    __tablename__ = "medicine_verifications"

    id: Mapped[str] = col(String(36), primary_key=True, default=uid)
    submission_id: Mapped[str] = col(ForeignKey("medicine_submissions.id"), index=True)
    reviewer_id: Mapped[str] = col(String(36))
    decision: Mapped[str] = col(String(24))
    evidence: Mapped[str] = col(String(500))
    created_at: Mapped[datetime] = col(default=now)
