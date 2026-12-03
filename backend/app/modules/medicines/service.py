import hashlib
import json
import unicodedata
from difflib import SequenceMatcher

from fastapi import HTTPException
from sqlalchemy import case, or_, select, update
from sqlalchemy.dialects.mysql import match

from app.database.catalogue import CatalogueVersion, DataSource, Medicine, Submission, Verification

IDENTITY_FIELDS = ("name", "composition", "strength", "dosage_form", "manufacturer", "pack_size")


def normalized(value):
    text = unicodedata.normalize("NFKC", value or "").casefold()
    return "".join(character for character in text if
                   character.isalnum() or unicodedata.category(character).startswith("M"))


def search_tokens(value):
    text = unicodedata.normalize("NFKC", value)
    return "".join(character if character.isalnum() or
                   unicodedata.category(character).startswith("M") else " " for character in text).split()


def fingerprint(value):
    return hashlib.sha256(json.dumps([normalized(value.get(key)) for key in IDENTITY_FIELDS],
                                    ensure_ascii=False).encode()).hexdigest()


def medicine_view(medicine):
    return {"id": medicine.id, **medicine.identity, "source_reference": medicine.source_reference,
            "verified_at": medicine.verified_at.isoformat() + "Z"}


def product_view(product):
    return {"id": product.id, "master_medicine_id": product.master_medicine_id, **product.identity,
            "private": product.private, "contribution_status": product.contribution_status}


def submission_view(row):
    return {"id": row.id, "identity": row.identity, "status": row.status, "candidates": row.candidates,
            "source_id": row.source_id, "master_medicine_id": row.master_medicine_id,
            "source_reference": row.source_reference, "created_at": row.created_at.isoformat() + "Z"}


def critical_complete(identity):
    fields = ("name", "manufacturer", "pack_size") if identity.get("item_type") == "medical_supply" else IDENTITY_FIELDS
    return all(normalized(identity.get(field)) for field in fields)


async def duplicate_candidates(db, identity):
    name = normalized(identity["name"])
    manufacturer = normalized(identity.get("manufacturer"))
    tests = [Medicine.search_name.startswith(name[:max(2, min(len(name), 5))])]
    if manufacturer:
        tests.append(Medicine.search_manufacturer == manufacturer)
    if identity.get("barcode"):
        tests.append(Medicine.barcode == identity["barcode"])
    rows = await db.scalars(select(Medicine).where(or_(*tests)).order_by(Medicine.id).limit(120))
    matches = []
    for row in rows:
        exact_barcode = bool(row.barcode and row.barcode == identity.get("barcode"))
        exact_identity = critical_complete(identity) and row.fingerprint == fingerprint(identity)
        similarity = SequenceMatcher(None, row.search_name, name, autojunk=False).ratio()
        if exact_barcode or exact_identity or similarity >= 0.62:
            matches.append({"id": row.id, "name": row.name, "score": round(similarity, 3),
                            "same_barcode": exact_barcode, "same_identity": exact_identity,
                            "manufacturer": row.identity.get("manufacturer"),
                            "strength": row.identity.get("strength"),
                            "pack_size": row.identity.get("pack_size")})
    return sorted(matches, key=lambda item: (item["same_barcode"], item["same_identity"], item["score"]),
                  reverse=True)[:12]


async def review_submission(db, submission_id, data, reviewer_id):
    row = await db.scalar(select(Submission).where(Submission.id == submission_id).with_for_update())
    if not row:
        raise HTTPException(404, "Submission not found")
    if row.status not in ("PENDING", "UNDER_REVIEW"):
        raise HTTPException(409, "Submission already resolved")
    identity = data.identity.model_dump(mode="json") if data.identity else row.identity
    if data.decision == "DUPLICATE":
        master = await db.get(Medicine, str(data.master_medicine_id))
        if not master:
            raise HTTPException(404, "Master medicine not found")
        if not critical_complete(identity) or fingerprint(identity) != master.fingerprint or (
            identity.get("barcode") and master.barcode and identity["barcode"] != master.barcode
        ):
            raise HTTPException(422, "Confirm the exact composition, strength, dosage form, manufacturer and pack")
        row.master_medicine_id = master.id
    elif data.decision == "VERIFIED":
        source = await db.get(DataSource, str(data.source_id))
        if not source or not source.enabled:
            raise HTTPException(422, "Choose an active data source")
        if not critical_complete(identity):
            raise HTTPException(422, "Complete the critical identity fields using the cited source")
        tests = [Medicine.fingerprint == fingerprint(identity)]
        if identity.get("barcode"):
            tests.append(Medicine.barcode == identity["barcode"])
        if await db.scalar(select(Medicine.id).where(or_(*tests)).limit(1)):
            raise HTTPException(409, "Review the existing medicine as a possible duplicate")
        searchable = [identity[key] for key in (*IDENTITY_FIELDS, "brand", "generic_name", "description")
                      if identity.get(key)]
        searchable.extend(identity.get("aliases", []))
        master = Medicine(
            identity=identity, name=identity["name"], search_name=normalized(identity["name"])[:200],
            search_manufacturer=normalized(identity.get("manufacturer"))[:160],
            search_text=" ".join(searchable), barcode=identity.get("barcode"), fingerprint=fingerprint(identity),
            source_id=source.id, source_reference=data.evidence,
        )
        db.add(master)
        await db.flush()
        row.master_medicine_id = master.id
        row.source_id = source.id
        await db.execute(update(CatalogueVersion).where(CatalogueVersion.id == 1)
                         .values(version=CatalogueVersion.version + 1))
    row.status = data.decision
    row.identity = identity
    row.source_reference = data.evidence
    db.add(Verification(submission_id=row.id, reviewer_id=reviewer_id, decision=data.decision, evidence=data.evidence))
    return row


def search_statement(query, limit, mysql):
    key = normalized(query)[:200]
    clauses = [Medicine.barcode == query, Medicine.search_name.startswith(key),
               Medicine.search_manufacturer.startswith(key)]
    terms = search_tokens(query)[:8]
    if mysql and terms:
        fulltext = match(Medicine.search_text, against=" ".join(f"+{term}*" for term in terms)).in_boolean_mode()
        clauses.append(fulltext)
    rank = case((Medicine.barcode == query, 0), (Medicine.search_name == key, 1),
                (Medicine.search_name.startswith(key), 2), else_=3)
    return select(Medicine).where(or_(*clauses)).order_by(rank, Medicine.search_name, Medicine.id).limit(limit)


async def similar_names(db, query, limit):
    value = normalized(query)
    if len(value) < 4:
        return []
    prefixes = {value[:2], value[:2][::-1]}
    rows = await db.scalars(select(Medicine).where(or_(*(Medicine.search_name.startswith(prefix) for prefix in prefixes)))
                            .order_by(Medicine.search_name).limit(300))
    ranked = []
    for row in rows:
        candidates = [row.search_name, *map(normalized, search_tokens(row.name)[:3]),
                      *map(normalized, row.identity.get("aliases", []))]
        score = max(SequenceMatcher(None, value, candidate, autojunk=False).ratio() for candidate in candidates)
        ranked.append((score, row))
    ranked.sort(key=lambda item: item[0], reverse=True)
    return [row for score, row in ranked[:limit] if score >= 0.68]
