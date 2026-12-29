"""Exercise actual SQL storage and lock contention without a running rec-server."""
from concurrent.futures import ThreadPoolExecutor
import os
from unittest.mock import Mock
from uuid import uuid4

import pytest
from rec_console.infrastructure import metadata
from rec_console.module.serving import experiments
from rec_console.module.serving.service import ServingGraphStore


@pytest.fixture(params=["sqlite", "postgres"])
def database(request, tmp_path, monkeypatch):
    url = "sqlite"
    if request.param == "postgres":
        url = os.environ.get("OPENREC_TEST_METADATA_URL")
        if not url:
            pytest.skip("set OPENREC_TEST_METADATA_URL to an isolated PostgreSQL database")
    monkeypatch.setenv("REC_CONSOLE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("OPENREC_METADATA_URL", url)
    return tmp_path


def test_serialized_writers_and_recovery(database):
    path = database / "experiments" / uuid4().hex / "pending.json"
    metadata.write(path, {"version": 0})
    def increment(_):
        with metadata.writer():
            row = metadata.read(path)
            metadata.write(path, {"version": row["version"] + 1})
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(increment, range(10)))
    assert metadata.read(path) == {"version": 10}
    metadata.remove(path)
    assert not metadata.exists(path)
    with pytest.raises(FileNotFoundError):
        metadata.read(path)


def test_graph_history_and_rollback(database):
    name = "r" + uuid4().hex
    client = Mock()
    client.activate.return_value = {"checksum": "sum"}
    store = ServingGraphStore(client)
    for version in ("v1", "v2"):
        store._persist({"version":version, "graph":{"value": version}}, name)
    assert [row["version"] for row in store.history(name)] == ["v2", "v1"]
    store.rollback("v1", name)
    assert store._read(store._experiment_root(name) / "current.json")["version"] == "v1"
    assert not (store._experiment_root(name) / "current.json").exists()


def test_legacy_pending_is_imported_once(tmp_path, monkeypatch):
    monkeypatch.setenv("REC_CONSOLE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("OPENREC_METADATA_URL", "sqlite")
    pending = tmp_path / "experiments" / "pending.json"
    pending.parent.mkdir()
    pending.write_text('{"before": true}')
    assert metadata.read(pending)["before"] is True
    metadata.remove(pending)
    assert pending.exists() and not metadata.exists(pending)


def test_replica_delivery(monkeypatch):
    monkeypatch.setenv("OPENREC_FACT_REPLICAS", "http://a,http://b")
    def facts(self, *_):
        return dict(cluster=True, pending=int(self.base_url.endswith("b")), lost=0)
    monkeypatch.setattr(experiments.RecServerClient, "_request", facts)
    assert not experiments.delivery_ready(None)


def test_metadata_readiness(database, monkeypatch):
    from fastapi import HTTPException
    from rec_console.module.monitor.router import ready
    assert ready() == {"status": "ok"}
    monkeypatch.setattr(metadata, "_connect", Mock(side_effect=RuntimeError("db detail")))
    with pytest.raises(HTTPException) as failure:
        ready()
    assert failure.value.status_code == 503
    assert "db detail" not in failure.value.detail


def test_replica_sync_checks_generation_and_survives_a_missing_peer(monkeypatch):
    catalog = dict(plans=[], generation="new")
    monkeypatch.delenv("OPENREC_FACT_REPLICAS", raising=False)
    assert experiments.replica_sync(catalog) is None
    monkeypatch.setenv("OPENREC_FACT_REPLICAS", "http://a/,http://a, http://b,http://c")

    def probe(self, method, path):
        assert method == "GET" and path.endswith("/plans")
        if self.base_url.endswith("c"):
            raise experiments.RecServerError("unreachable")
        return dict(catalog, generation="old") if self.base_url.endswith("b") else catalog

    monkeypatch.setattr(experiments.RecServerClient, "_request", probe)
    assert experiments.replica_sync(catalog) == dict(total=3, matched=1, unavailable=1)
