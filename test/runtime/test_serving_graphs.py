import pytest

from rec_console.module.runtime.service import ServingGraphStore


GRAPH = {
    "nodes": [
        {"name": "source", "clazz": "example.Source", "configClazz": None,
         "open": True, "timeout": 100, "content": {}},
        {"name": "sink", "clazz": "example.Sink", "configClazz": None,
         "open": True, "timeout": 100, "content": {}},
    ],
    "edges": [{"from": "source", "to": "sink"}],
}


class FakeClient:
    def __init__(self):
        self.version = "classpath-default"
        self.graph = GRAPH

    def current(self, experiment=None):
        return {"version": self.version, "checksum": "checksum-" + self.version, "loadedAt": None,
                "graph": self.graph}

    def activate(self, graph, version, experiment="default"):
        self.graph, self.version = graph, version
        return {"version": version, "checksum": "checksum-" + version, "graph": graph}


def test_publish_and_rollback_full_graph(tmp_path):
    client = FakeClient()
    store = ServingGraphStore(client, tmp_path)
    assert store.current()["history"][0]["version"] == "classpath-default"
    first = store.publish(GRAPH)
    changed = {**GRAPH, "nodes": [{**GRAPH["nodes"][0], "timeout": 200}, GRAPH["nodes"][1]]}
    second = store.publish(changed)

    assert store.current()["version"] == second["version"]
    rolled_back = store.rollback(first["version"])
    assert rolled_back["version"] == first["version"]
    assert client.graph["nodes"][0]["timeout"] == 100


def test_rejects_invalid_graph(tmp_path):
    store = ServingGraphStore(FakeClient(), tmp_path)
    with pytest.raises(ValueError, match="existing nodes"):
        store.publish({**GRAPH, "edges": [{"from": "source", "to": "missing"}]})


def test_enable_restores_published_experiment_after_runtime_restart(tmp_path):
    class RecoveryClient(FakeClient):
        def __init__(self):
            super().__init__()
            self.experiments = {"default": {"enabled": True}}

        def current(self, experiment=None):
            result = super().current(experiment)
            if experiment is None:
                result["experiments"] = self.experiments
            return result

        def create_experiment(self, name):
            self.experiments[name] = {"enabled": False}

        def set_experiment_enabled(self, name, enabled):
            self.experiments[name]["enabled"] = enabled
            return self.experiments[name]

    client = RecoveryClient()
    store = ServingGraphStore(client, tmp_path)
    client.create_experiment("test1")
    store.publish(GRAPH, "test1")
    client.experiments.pop("test1")  # simulate rec-server restart

    result = store.set_experiment_enabled("test1", True)

    assert result["enabled"] is True
    assert "test1" in client.experiments


def test_restart_confirms_lost_ack_without_replaying_publish(database):
    client = FakeClient()
    store = ServingGraphStore(client)
    before = store.current()["version"]
    calls = []

    def lose_response(graph, version, experiment):
        calls.append(version)
        client.version, client.graph = version, graph
        raise TimeoutError("response lost")

    activate = client.activate
    client.activate = lose_response
    with pytest.raises(TimeoutError):
        store.publish(GRAPH)
    client.activate = activate
    restarted = ServingGraphStore(client)
    status = restarted.current()
    assert [x["version"] for x in status["history"]] == [calls[0], before]
    assert status["publication"]["status"] == "ACTIVE"
    assert restarted.rollback()["version"] == before
    assert len(calls) == 1


def test_graph_nested_map_order_survives_restart_and_rollback(database):
    import json
    from copy import deepcopy
    from hashlib import sha256

    class OrderedClient(FakeClient):
        def activate(self, graph, version, experiment="default"):
            result = super().activate(graph, version, experiment)
            result["checksum"] = sha256(json.dumps(graph).encode()).hexdigest()
            return result

    client = OrderedClient()
    first = deepcopy(GRAPH)
    first["nodes"][0]["content"] = {"weights": {"z": 1, "a": 2}}
    store = ServingGraphStore(client)
    saved = store.publish(first)
    store.publish(GRAPH)
    result = ServingGraphStore(client).rollback(saved["version"])
    assert result["checksum"] == saved["checksum"]
    assert list(result["graph"]["nodes"][0]["content"]["weights"]) == ["z", "a"]


def test_wrong_node_timeout_does_not_confirm_a_matching_version(database):
    from rec_console.module.runtime.repository import PendingConflict

    client = FakeClient()
    store = ServingGraphStore(client)
    wrong = {**GRAPH, "nodes": [{**GRAPH["nodes"][0], "timeout": 501}, GRAPH["nodes"][1]]}
    activate = client.activate
    client.activate = lambda graph, version, name: activate(wrong, version, name)
    with pytest.raises(PendingConflict):
        store.publish(GRAPH)
    assert store.current()["publication"]["status"] == "PENDING"
    assert store.releases("default").current()["version"] == "classpath-default"
    client.graph = GRAPH
    assert store.current()["publication"]["status"] == "ACTIVE"


@pytest.mark.parametrize("change", ["extra", "edge"])
def test_mismatched_topology_never_confirms_a_publication(database, change):
    from rec_console.module.runtime.repository import PendingConflict

    client = FakeClient()
    store = ServingGraphStore(client)
    wrong = {**GRAPH, "edges": list(GRAPH["edges"]), "nodes": list(GRAPH["nodes"])}
    if change == "extra":
        wrong["nodes"].append({**GRAPH["nodes"][0], "name": "unrequested"})
    else:
        wrong["edges"] = []
    activate = client.activate
    client.activate = lambda graph, version, name: activate(wrong, version, name)
    with pytest.raises(PendingConflict):
        store.publish(GRAPH)
    assert store.current()["publication"]["status"] == "PENDING"
    client.graph = GRAPH
    assert store.current()["publication"]["status"] == "ACTIVE"


def test_user_and_item_default_graphs_have_separate_histories(database):
    items = ServingGraphStore(FakeClient())
    users = ServingGraphStore(FakeClient(), target="user")
    item = items.publish(GRAPH)
    user = users.publish(GRAPH)
    assert items.releases("default").current()["version"] == item["version"]
    assert users.releases("default").current()["version"] == user["version"]
    with pytest.raises(ValueError, match="default runtime only"):
        users.publish(GRAPH, "experiment")
    users.rollback("classpath-default")
    assert items.current()["version"] == item["version"]


@pytest.mark.parametrize("status", [400, 409, 422, 503])
def test_graph_rejection_and_uncertain_outcome(database, status):
    from fastapi import HTTPException

    from rec_console.infrastructure.client.rec_server import RecServerError
    from rec_console.module.runtime.router import graph_errors

    client = FakeClient()
    store = ServingGraphStore(client, target="user")
    before = store.current()
    repo = store.releases("default")

    def fail(*args):
        raise RecServerError("candidate failed", status=status)

    client.activate = fail
    uncertain = status == 503
    with pytest.raises(RecServerError if uncertain else HTTPException) as exc:
        with graph_errors():
            store.publish(GRAPH)
    if not uncertain:
        assert exc.value.status_code == status
    assert bool(repo.pending()) == uncertain
    assert repo.current()["version"] == before["version"]
    assert store.current()["checksum"] == before["checksum"]
