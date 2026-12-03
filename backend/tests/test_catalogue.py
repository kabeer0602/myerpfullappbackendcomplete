from io import StringIO

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.catalogue import DataSource, Submission
from app.modules.auth.totp import accepted_counter, code
from app.modules.medicines.import_catalogue import stage
from app.modules.medicines.service import normalized, search_tokens
from app.workers.provision import engine


def test_unicode_search_keeps_hindi_letter_marks():
    term = "डोलो 650"
    assert normalized(term) == "डोलो650"
    assert search_tokens(term) == ["डोलो", "650"]
    assert normalized("DOLO-650") == normalized("Dolo 650")


def test_totp_known_code_and_replay_window():
    secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    assert code(secret, 1) == "287082"
    assert accepted_counter(secret, "287082", None, timestamp=59) == 1
    assert accepted_counter(secret, "287082", 1, timestamp=59) is None


def test_permissioned_csv_stages_without_publishing(auth_app, tmp_path):
    _, _, config = auth_app
    path = tmp_path / "synthetic-catalogue.csv"
    path.write_text("name,manufacturer\nSynthetic fixture,Fixture lab\n,Missing name\n", encoding="utf-8")
    catalogue = engine(config.catalogue_dsn.get_secret_value(), config)
    try:
        with Session(catalogue) as db:
            source = DataSource(name="Fixture", reference="Fixture edition", permission_reference="Isolated test only")
            db.add(source)
            db.commit()
            source_id = source.id
            errors = StringIO()
            preview = stage(db, source_id, "Fixture edition", path, False, errors)
            assert preview == {"valid": 1, "staged": 0, "existing": 0, "invalid": 1}
            assert '"row": 3' in errors.getvalue()
            assert stage(db, source_id, "Fixture edition", path, True, StringIO())["staged"] == 1
            assert stage(db, source_id, "Fixture edition", path, True, StringIO())["existing"] == 1
            submission = db.scalars(select(Submission)).one()
            assert submission.status == "PENDING"
            assert submission.source_id == source_id
    finally:
        catalogue.dispose()
