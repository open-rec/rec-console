"""Check transaction boundaries, uncertain results and read-side reconciliation."""

from unittest.mock import Mock

import pytest

from rec_console import manage
from rec_console.infrastructure.database import metadata
from rec_console.infrastructure.client.rec_server import RecServerError
from rec_console.infrastructure.database import records
from rec_console.module.runtime import lifecycle, queries
from rec_console.module.runtime.repository import Releases, PendingConflict
from rec_console.module.runtime.service import ServingGraphStore


def test_commit_is_atomic_and_recoverable(database, monkeypatch):
    repo = Releases("graph", "default", database)
    original = dict(version="one", graph={"nodes": []})
    repo.accept(original)
    target = dict(version="two", graph={"nodes": []})
    intent = repo.begin("publish", target)
    with monkeypatch.context() as m:
        m.setattr(records, "confirm", Mock(side_effect=RuntimeError("crash")))
        with pytest.raises(RuntimeError):
            repo.accept(target, intent)
    assert repo.current() == original
    assert repo.history() == [original]
    assert repo.pending() == intent
    assert manage.pending()[0]["id"] == intent["operation_id"]
    with pytest.raises(PendingConflict):
        repo.begin("publish", target)
    manage.reject(intent["operation_id"], "admin", "owner still on one")
    with pytest.raises(ValueError):
        manage.reject(intent["operation_id"], "admin", "duplicate")
    assert repo.pending() is None
    assert repo.current() == original
    history = queries.publications("graph", "default", 20)["history"]
    assert [(r["status"], r["action"], r["actor"]) for r in history] == [
        ("CONFIRMED", "resolve", "admin"),
        ("REJECTED", "publish", "console"),
        ("CONFIRMED", "observe", "system"),
    ]


def test_reconcile_routing_on_read_and_rejected_changes(database):
    client = Mock()
    store = ServingGraphStore(client=client)
    desired = dict(param="ab", routes={"1": "canary"}, defaultExperiment="default")
    client.configure_routing.side_effect = RecServerError("timeout", timed_out=True)
    with pytest.raises(RecServerError):
        lifecycle.configure(store, {**desired, "sampleUser": "u1", "param": " ab "})
    assert manage.pending()[0]["kind"] == "routing"
    client.current.return_value = dict(version="one", graph={"nodes": [1]},
                                       checksum="initial", routing=desired)
    store.current()
    assert not manage.pending()
    assert lifecycle.routing_repo(store.root).current()["config"] == desired
    client.configure_routing.side_effect = RecServerError("refused", status=409)
    with pytest.raises(RecServerError):
        lifecycle.configure(store, {**desired, "routes": {}})
    assert not manage.pending()
    assert queries.publications("routing", "item", 1)["history"][0]["status"] == "REJECTED"


def test_failed_migration_can_be_retried(database):
    directory = database / "serving_graph"
    directory.mkdir()
    path = directory / "current.json"
    path.write_text("{")
    with pytest.raises(ValueError):
        with metadata.connection():
            pass
    path.write_text('{"version":"fixed","graph":{}}')
    assert Releases("graph", "default", directory).current()["version"] == "fixed"


def test_deleted_runtime_is_confirmed_on_default_graph_refresh(database):
    client = Mock()
    store = ServingGraphStore(client=client)
    client.delete_experiment.side_effect = RecServerError("timeout", timed_out=True)
    with pytest.raises(RecServerError):
        lifecycle.change(store, "old", "delete")
    assert manage.pending()[0]["resource"] == "old"
    client.current.return_value = dict(version="one", graph={"nodes": [1]},
                                       checksum="initial", experiments={})
    store.current()
    assert not manage.pending()
    assert lifecycle.lifecycle_repo(store.root, "old").current()["config"] == {"exists": False}
