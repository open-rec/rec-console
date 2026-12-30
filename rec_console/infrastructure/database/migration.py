"""Import legacy JSON and SQL records once, under a database-wide lock."""

import json
from pathlib import Path, PurePosixPath

from rec_console.config.settings import data_directory
from rec_console.infrastructure.database import records
from rec_console.infrastructure.database.connection import postgres, query
from rec_console.infrastructure.database.transaction import transaction

SQL = Path(__file__).resolve().parents[2] / "resources" / "sql"
DAGS = ("openrec_daily_recall", "openrec_daily_user_recall")


def _files(db):
    # A v1 store is authoritative, even where an old JSON file still exists.
    legacy = db.execute("SELECT 1 FROM openrec_documents "
                        "WHERE name='@schema1'").fetchone()
    areas = DAGS if legacy else DAGS + (
        "serving_graph", "experiments", "models")
    root = data_directory()
    for area in areas:
        for path in (root / area).rglob("*.json"):
            body = path.read_text(encoding="utf-8")
            json.loads(body)
            query(db, "INSERT INTO openrec_documents VALUES(?,?) "
                  "ON CONFLICT(name) DO NOTHING",
                  (path.relative_to(root).as_posix(), body))
    if not legacy:
        db.execute("INSERT INTO openrec_documents VALUES('@schema1','1')")


def _experiment(db, parts, item):
    if parts == ("experiments", "registry.json"):
        for ab_id, row in item.items():
            records.experiment(db, ab_id, row)
            records.experiment_versions(db, ab_id, row, imported=True)
    elif parts == ("experiments", "pending.json"):
        records.operation(db, "plans", "item", "install",
                          dict(version="legacy", rows=item), actor="legacy")
    elif len(parts) == 4 and parts[2].isdigit():
        records.report(db, parts[1], parts[2], Path(parts[3]).stem, item)


def _import(db, name, item):
    parts = PurePosixPath(name).parts
    area = parts[0]
    if area == "experiments":
        _experiment(db, parts, item)
        return
    if area == "serving_graph":
        scope = parts[1:-2] if parts[-2] == "history" else parts[1:-1]
        if not scope:
            kind, resource = "graph", "default"
        elif scope == ("user",):
            kind, resource = "graph", "user:default"
        elif scope == ("routing",):
            kind, resource = "routing", "item"
        elif len(scope) == 2 and scope[0] in ("experiments", "lifecycle"):
            kind = "graph" if scope[0] == "experiments" else "lifecycle"
            resource = scope[1]
        else:
            return
    elif area in DAGS:
        kind, resource = "dag", area
    elif area == "models" and len(parts) >= 3:
        # Three generations coexist on old volumes. A scene-specific
        # activation must never displace a newer global target.
        scope = parts[1:-2] if parts[-2] == "history" else parts[1:-1]
        resource = "/".join(scope)
        kind = "model"
        if scope not in (("item",), ("user",)):
            kind = "legacy_model"
    else:
        return
    stamp = item.get("activated_at") or item.get("published_at")
    if parts[-1] == "pending.json":
        records.operation(db, kind, resource, item.get("operation", "publish"),
                          item, stamp=stamp, actor="legacy")
        return
    if parts[-1] == "current.json":
        records.confirm(db, kind, resource, item, imported=True)
    elif parts[-2] == "history":
        records.operation(db, kind, resource, "import", item,
                          stamp=stamp, status="CONFIRMED", actor="legacy")
    else:
        return
    records.register(db, kind, resource, records.identity(kind, item),
                     "legacy", item, stamp)


def _ready(db):
    if postgres():
        # Read the catalog under the current statement snapshot. A name lookup
        # made before waiting on the migration lock can still miss a new table.
        table = db.execute(
            "SELECT 1 FROM pg_class WHERE relname='console_schema' "
            "AND relnamespace=current_schema()::regnamespace").fetchone()
    else:
        table = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' "
                           "AND name='console_schema'").fetchone()
    return table and db.execute("SELECT 1 FROM console_schema "
                                "WHERE version=1").fetchone()


def ensure(db):
    if _ready(db):
        return
    with transaction(db):
        if postgres():
            db.execute("SELECT pg_advisory_xact_lock(260001)")
        if _ready(db):
            return
        for stmt in (SQL / "001_control_plane.sql").read_text().split(";"):
            if stmt.strip():
                db.execute(stmt)
        _files(db)
        for name, body in db.execute(
                "SELECT name,body FROM openrec_documents "
                "WHERE name LIKE '%.json' ORDER BY name"):
            _import(db, name, json.loads(body))
        # File iteration order cannot reconstruct previous activations.
        db.execute("UPDATE console_operations SET previous_version=NULL "
                   "WHERE action='import'")
        query(db, "INSERT INTO console_schema VALUES (1,?)", (records.now(),))
