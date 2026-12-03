import argparse
import csv
import hashlib
import json
from collections.abc import Iterator
from itertools import islice
from pathlib import Path
from uuid import NAMESPACE_URL, UUID, uuid5

from openpyxl import load_workbook
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.config import settings
from app.database.catalogue import DataSource, Submission
from app.modules.medicines.schemas import Identity
from app.workers.provision import engine

MAX_ROWS = 250_000
ALLOWED_COLUMNS = frozenset(Identity.model_fields) - {"aliases"}


def source_rows(path: Path) -> Iterator[dict]:
    if path.suffix.lower() == ".csv":
        with path.open(encoding="utf-8-sig", newline="") as file:
            yield from csv.DictReader(file)
    elif path.suffix.lower() == ".xlsx":
        book = load_workbook(path, read_only=True, data_only=True)
        try:
            rows = book.active.values
            header = next(rows, None)
            if not header:
                raise ValueError("The workbook needs a header row")
            for row in rows:
                yield dict(zip(header, row))
        finally:
            book.close()
    else:
        raise ValueError("Use a .csv or .xlsx file")


def file_digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def stage(database, source_id, evidence, path, apply, output):
    if not 8 <= len(evidence.strip()) <= 420:
        raise ValueError("Use an edition or evidence reference of 8 to 420 characters")
    source = database.get(DataSource, source_id)
    if not source or not source.enabled:
        raise ValueError("Select an active source with documented commercial permission")
    checksum = file_digest(path)
    rows = enumerate(source_rows(path), start=2)
    valid = staged = existing = invalid = 0
    while batch := list(islice(rows, 500)):
        if batch[-1][0] > MAX_ROWS + 1:
            raise ValueError("The import exceeds the row limit. Split the file and retry.")
        for line, raw in batch:
            values = {}
            for field, value in raw.items():
                if field in ALLOWED_COLUMNS and value is not None and str(value).strip():
                    values[field] = str(value).strip()
            try:
                entry = Identity.model_validate(values)
            except ValidationError as error:
                invalid += 1
                output.write(json.dumps({"row": line, "fields": [item["loc"] for item in error.errors()]}) + "\n")
                continue
            valid += 1
            if not apply:
                continue
            submission_id = str(uuid5(NAMESPACE_URL, f"erp:medicine-import:{source_id}:{checksum}:{line}"))
            if database.get(Submission, submission_id):
                existing += 1
                continue
            database.add(Submission(id=submission_id, identity=entry.model_dump(mode="json"),
                                    source_id=source_id, source_reference=f"{evidence} · row {line}"))
            staged += 1
        if apply:
            database.commit()
    return {"valid": valid, "staged": staged, "existing": existing, "invalid": invalid}


def main():
    parser = argparse.ArgumentParser(description="Preview or stage permissioned catalogue files for human review")
    parser.add_argument("file", type=Path)
    parser.add_argument("--source", required=True, type=UUID)
    parser.add_argument("--evidence", required=True)
    parser.add_argument("--errors", required=True, type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.file.resolve() == args.errors.resolve():
        parser.error("Use a separate path for the validation report")
    config = settings()
    connection = engine(config.catalogue_dsn.get_secret_value(), config)
    try:
        with Session(connection) as database, args.errors.open("x", encoding="utf-8") as output:
            print(json.dumps(stage(database, str(args.source), args.evidence, args.file, args.apply, output)))
    finally:
        connection.dispose()


if __name__ == "__main__":
    main()
