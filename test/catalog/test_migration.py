import json
from contextlib import closing

from rec_console.infrastructure.database.connection import connect, query
from rec_console.infrastructure.database import metadata


def test_migrate_existing_sql_keeps_deleted_intents_deleted(database):
    with closing(connect()) as db:
        db.execute("CREATE TABLE openrec_documents (name TEXT PRIMARY KEY, body TEXT NOT NULL)")
        db.execute("INSERT INTO openrec_documents VALUES ('@schema1','1')")
        query(db, "INSERT INTO openrec_documents VALUES (?,?)", (
            "serving_graph/current.json", json.dumps({"version":"from-db","graph":{}})))
    area = database / "serving_graph"
    area.mkdir()
    (area / "pending.json").write_text('{"version":"deleted"}')
    area = database / "openrec_daily_recall"
    area.mkdir()
    (area / "current.json").write_text('{"version":"daily","config":{}}')
    for _ in range(2):
        with metadata.connection() as db:
            rows = db.execute("SELECT kind,version FROM console_runtime ORDER BY kind").fetchall()
            assert rows == [("dag", "daily"), ("graph", "from-db")]
            assert not db.execute("SELECT 1 FROM console_operations WHERE status='PENDING'").fetchone()


def test_scene_history_cannot_replace_global_model(database):
    for name, scene, version in [("item", "global", "current"),
                                 ("item/home", "home", "older"), ("home", "home", "first")]:
        root = database / "models" / name
        root.mkdir(parents=True, exist_ok=True)
        (root / "current.json").write_text(json.dumps(dict(scene=scene, version=version)))
    with metadata.connection() as db:
        assert db.execute("SELECT version FROM console_runtime WHERE kind='model'").fetchall() == [
            ("global/current",)]
        assert db.execute("SELECT count(*) FROM console_runtime WHERE kind='legacy_model'").fetchone()[0] == 2


def test_migrate_lifecycle_and_routing_separately_from_graph(database):
    from rec_console.module.runtime.repository import Releases

    area = database / "serving_graph"
    for name, version in (("", "main"), ("lifecycle/b", "enabled"), ("routing", "routes")):
        directory = area / name
        directory.mkdir(parents=True, exist_ok=True)
        (directory / "current.json").write_text(json.dumps({"version": version}))
    for kind, key, expected in [("graph", "default", "main"),
                                ("routing", "item", "routes"), ("lifecycle", "b", "enabled")]:
        assert Releases(kind, key, area).current()["version"] == expected
