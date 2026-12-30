"""Exercise actual SQL storage and lock contention without a running rec-server."""
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import Mock
from uuid import uuid4

import pytest
from rec_console.infrastructure.database import metadata
from rec_console.infrastructure.lock import writer
from rec_console.module.experiment import lifecycle as experiments
from rec_console.module.runtime.service import ServingGraphStore


def test_serialized_writers_and_recovery(database):
    repo = ServingGraphStore().releases("counter")
    repo.accept({"version": 0})

    def increment(_):
        with writer.writer():
            item = {"version": repo.current()["version"] + 1}
            repo.accept(item, repo.begin("publish", item))

    with ThreadPoolExecutor(4) as pool:
        list(pool.map(increment, range(10)))
    assert repo.current() == {"version": 10}
    assert not repo.pending()
    assert len(repo.history()) == 11


def test_writer_commits_intent_before_remote_call(database, monkeypatch):
    from contextlib import closing
    from rec_console.infrastructure.database.connection import connect

    repo = ServingGraphStore().releases("demo")
    connections = Mock(wraps=metadata._connect)
    monkeypatch.setattr(metadata, "_connect", connections)
    with writer.writer():
        intent = repo.begin("publish", {"version": "candidate"})
        with closing(connect()) as external:
            rows = external.execute("SELECT status FROM console_operations").fetchall()
            assert rows == [("PENDING",)]
        repo.accept({"version": "candidate"}, intent)
        if metadata.postgres():
            assert connections.call_count == 1
    assert repo.current()["version"] == "candidate"
    if metadata.postgres():
        assert connections.call_count == 2


def test_graph_history_and_rollback(database):
    name = "r" + uuid4().hex
    client = Mock()
    client.activate.side_effect = lambda graph, version, name: {
        "graph":graph, "version":version, "checksum": "sum"}
    client.current.return_value = {"version":"v2","graph":{"value":"v2"},"checksum":"sum"}
    store = ServingGraphStore(client)
    for version in ("v1", "v2"):
        store.releases(name).accept({"version":version, "graph":{"value": version}})
    assert [row["version"] for row in store.history(name)] == ["v2", "v1"]
    store.rollback("v1", name)
    assert store.releases(name).current()["version"] == "v1"
    assert not (store._experiment_root(name) / "current.json").exists()


def test_legacy_pending_is_imported_once(tmp_path, monkeypatch):
    monkeypatch.setenv("REC_CONSOLE_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("OPENREC_METADATA_URL", "sqlite")
    pending = tmp_path / "experiments" / "pending.json"
    pending.parent.mkdir()
    pending.write_text('{"before": true}')
    from rec_console.module.experiment.repository import Experiments
    repo = Experiments(pending.parent)
    assert repo.waiting()["before"] is True
    repo.reject()
    assert pending.exists() and Experiments(pending.parent).waiting() is None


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


def test_concurrent_first_requests_install_schema_once(database, monkeypatch):
    from threading import Barrier, local

    from rec_console.infrastructure.database import migration

    # All readers see an empty database before the first one takes the lock.
    workers = 8
    waiting = Barrier(workers, timeout=10)
    worker = local()
    ready = migration._ready

    def simultaneous_check(db):
        result = ready(db)
        if not getattr(worker, "started", False):
            worker.started = True
            waiting.wait()
        return result

    def first_request(_):
        with metadata.connection() as db:
            return db.execute("SELECT version FROM console_schema").fetchall()

    monkeypatch.setattr(migration, "_ready", simultaneous_check)
    with ThreadPoolExecutor(workers) as pool:
        assert list(pool.map(first_request, range(workers))) == [[(1,)]] * workers
