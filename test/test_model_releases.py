import json
import hashlib

from rec_console.module.model.releases import ModelReleaseStore


class FakeStore(ModelReleaseStore):
    def _load(self, scene, manifest):
        self.live = {"path": "/models/releases/item/%s/%s/lr.pth" % (scene, manifest["version"]),
                     "dim": 7, "target_type": "item"}
        return self.live

    def _runtime(self, target_type):
        return self.live


def artifact(root, scene, version, passed=True):
    path = root / "item" / scene / version
    path.mkdir(parents=True)
    (path / "lr.pth").write_bytes(b"model")
    feature = {
        "version": 1,
        "model_type": "lr",
        "input_dim": 7,
        "user": [],
        "item": [],
    }
    feature_bytes = json.dumps(feature).encode()
    (path / "lr.features.json").write_bytes(feature_bytes)
    manifest = {
        "scene": scene,
        "version": version,
        "model_type": "lr",
        "model": "lr.pth",
        "feature": "lr.features.json",
        "input_dim": 7,
        "feature_sha256": hashlib.sha256(feature_bytes).hexdigest(),
        "metrics": {"auc": 0.7},
        "gate": {"passed": passed},
    }
    (path / "manifest.json").write_text(json.dumps(manifest))


def test_publish_and_rollback_retained_model(tmp_path):
    artifacts, data = tmp_path / "artifacts", tmp_path / "data"
    artifact(artifacts, "home", "20260820-r001")
    artifact(artifacts, "home", "20260821-r001")
    store = FakeStore(artifacts, data)
    store.publish("home", "20260820-r001")
    artifact(artifacts, "home", "20260822-r001")
    assert store.list("home")["rollback_target"] is None
    assert (
        store.publish("home", "20260821-r001")["active_version"]
        == "20260821-r001"
    )
    assert store.rollback("home")["active_version"] == "20260820-r001"


def test_publish_rejects_failed_evaluation(tmp_path):
    artifact(tmp_path / "artifacts", "home", "bad", passed=False)
    store = FakeStore(tmp_path / "artifacts", tmp_path / "data")
    try:
        store.publish("home", "bad")
        assert False
    except ValueError as error:
        assert "evaluation" in str(error)


def test_publish_rejects_tampered_feature_sidecar(tmp_path):
    root = tmp_path / "artifacts"
    artifact(root, "home", "bad")
    (root / "item" / "home" / "bad" / "lr.features.json").write_text("{}")
    store = FakeStore(root, tmp_path / "data")
    try:
        store.publish("home", "bad")
        assert False
    except ValueError as error:
        assert "checksum" in str(error)


def test_publish_rejects_catalog_provenance_mismatch(tmp_path):
    root = tmp_path / "artifacts"
    artifact(root, "home", "bad")
    path = root / "item" / "home" / "bad" / "manifest.json"
    manifest = json.loads(path.read_text())
    manifest["catalog_version"] = 1
    manifest["catalog_sha256"] = "different"
    path.write_text(json.dumps(manifest))
    store = FakeStore(root, tmp_path / "data")
    try:
        store.publish("home", "bad")
        assert False
    except ValueError as error:
        assert "catalog_version" in str(error) or "catalog_sha256" in str(
            error
        )


def test_publication_is_global_per_target_not_per_training_scene(tmp_path):
    artifacts = tmp_path / "artifacts"
    artifact(artifacts, "home", "v1")
    artifact(artifacts, "search", "v2")
    store = FakeStore(artifacts, tmp_path / "data")
    store.publish("home", "v1")
    store.publish("search", "v2")
    assert store.list("home")["active"]["scene"] == "search"
    assert len(store.list("global")["releases"]) == 2
    assert store.rollback("global")["active_version"] == "v1"


def test_publish_rejects_changed_feature_selection(tmp_path):
    import pytest

    artifact(tmp_path, "global", "v1")
    path = tmp_path / "item/global/v1/manifest.json"
    manifest = json.loads(path.read_text())
    manifest["feature_selection"] = {
        "user": ["user.age"],
        "candidate": ["item.weight"],
    }
    path.write_text(json.dumps(manifest))
    with pytest.raises(ValueError, match="feature_selection"):
        FakeStore(tmp_path, tmp_path / "data").publish("global", "v1")


def test_global_rollback_distinguishes_same_version_across_scenes(tmp_path):
    import pytest

    artifact(tmp_path, "home", "v1")
    artifact(tmp_path, "search", "v1")
    store = FakeStore(tmp_path, tmp_path / "data")
    store.publish("search", "v1")
    store.publish("home", "v1")
    assert store.rollback("global")["active"]["scene"] == "search"
    with pytest.raises(ValueError, match="ambiguous"):
        store.rollback("global", "v1")


def test_publish_cannot_override_features():
    import pytest
    from pydantic import ValidationError
    from rec_console.module.model.schemas import ModelPublishRequest

    with pytest.raises(ValidationError):
        ModelPublishRequest(scene="global", version="v1", feature_selection={})


def test_concurrent_publications_share_lock_across_store_instances(tmp_path):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event

    root = tmp_path / "artifacts"
    for version in ("v1", "v2"):
        artifact(root, "home", version)
    first_loaded, finish_first, second_started, second_loaded = (Event() for _ in range(4))
    runtime = {}

    class BlockingStore(FakeStore):
        def _load(self, scene, manifest):
            version = manifest["version"]
            runtime["version"] = version
            if version == "v1":
                first_loaded.set()
                assert finish_first.wait(5)
            else:
                second_loaded.set()
            return super()._load(scene, manifest)

    first = BlockingStore(root, tmp_path / "data")
    second = BlockingStore(root, tmp_path / "data")
    def publish_second():
        second_started.set()
        return second.publish("home", "v2")

    with ThreadPoolExecutor(max_workers=2) as executor:
        a = executor.submit(first.publish, "home", "v1")
        try:
            assert first_loaded.wait(5)
            b = executor.submit(publish_second)
            assert second_started.wait(5)
            assert not second_loaded.wait(0.1)
        finally:
            finish_first.set()
        a.result(timeout=5)
        b.result(timeout=5)
    assert runtime["version"] == second.list("home")["active_version"] == "v2"
    assert len(list((tmp_path / "data/models/item/history").glob("*.json"))) == 2


def test_rollback_waits_for_publication_before_selecting_previous(tmp_path):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Event

    root = tmp_path / "artifacts"
    for version in ("v1", "v2"):
        artifact(root, "home", version)
    loaded, finish, rollback_started = Event(), Event(), Event()
    runtime = {}

    class BlockingStore(FakeStore):
        def _load(self, scene, manifest):
            runtime["version"] = manifest["version"]
            if manifest["version"] == "v2":
                loaded.set()
                assert finish.wait(5)
            return super()._load(scene, manifest)

    store = BlockingStore(root, tmp_path / "data")
    store.publish("home", "v1")
    other = BlockingStore(root, tmp_path / "data")
    def rollback():
        rollback_started.set()
        return other.rollback("home")

    with ThreadPoolExecutor(max_workers=2) as executor:
        a = executor.submit(store.publish, "home", "v2")
        try:
            assert loaded.wait(5)
            b = executor.submit(rollback)
            assert rollback_started.wait(5)
        finally:
            finish.set()
        a.result(timeout=5)
        assert b.result(timeout=5)["active_version"] == "v1"
    assert runtime["version"] == store.list("home")["active_version"] == "v1"


def test_atomic_write_failure_preserves_current_and_removes_temporary(tmp_path, monkeypatch):
    import pytest
    import rec_console.infrastructure.files as module

    path = tmp_path / "current.json"
    path.write_text('{"version": "old"}')
    def fail_replace(*args):
        raise OSError("disk error")
    monkeypatch.setattr(module.os, "replace", fail_replace)
    with pytest.raises(OSError, match="disk error"):
        ModelReleaseStore._write(path, {"version": "new"})
    assert json.loads(path.read_text())["version"] == "old"
    assert list(tmp_path.iterdir()) == [path]


def test_lost_load_response_and_write_failure_recover_after_restart(tmp_path, monkeypatch):
    import pytest

    root = tmp_path / "artifacts"
    for version in ("v1", "v2", "v3"):
        artifact(root, "home", version)
    store = FakeStore(root, tmp_path / "data")
    store.publish("home", "v1")
    original = store._write

    def fail_current(path, value):
        if path.name == "current.json":
            raise OSError("disk full")
        original(path, value)

    monkeypatch.setattr(store, "_write", fail_current)
    with pytest.raises(RuntimeError, match="pending"):
        store.publish("home", "v2")
    listing = store.list("global")
    assert listing["active"] is None
    assert listing["pending"]["version"] == "v2"
    with pytest.raises(RuntimeError, match="reconciliation"):
        store.rollback("global")
    restarted = FakeStore(root, tmp_path / "data")
    restarted.live = store.live
    assert restarted.list("global")["active_version"] == "v2"
    load = restarted._load

    def lose_response(scene, manifest):
        load(scene, manifest)
        raise TimeoutError()

    monkeypatch.setattr(restarted, "_load", lose_response)
    with pytest.raises(TimeoutError):
        restarted.publish("home", "v3")
    assert restarted.list("global")["active_version"] == "v3"
    assert restarted.list("global")["rollback_target"]["version"] == "v2"
    assert len(list((restarted.data_root / "item/history").glob("*.json"))) == 3


def test_retry_pending_rollback_does_not_flip_back(tmp_path, monkeypatch):
    import pytest

    for version in ("a", "b", "c"):
        artifact(tmp_path, "home", version)
    store = FakeStore(tmp_path, tmp_path / "data")
    store.publish("home", "a")
    store.publish("home", "b")
    load = store._load

    def lose_response(scene, manifest):
        load(scene, manifest)
        raise TimeoutError()

    monkeypatch.setattr(store, "_load", lose_response)
    with pytest.raises(TimeoutError):
        store.rollback("global")
    assert store.rollback("global")["active_version"] == "a"
    assert len(list((store.data_root / "item/history").glob("*.json"))) == 3


def test_missing_activation_acknowledgement_preserves_intent(tmp_path):
    import io
    from unittest.mock import patch

    import pytest

    artifact(tmp_path, "home", "v1")
    store = ModelReleaseStore(tmp_path, tmp_path / "data")
    expected = "/models/releases/item/home/v1/lr.pth"
    replies = [io.BytesIO(b"{}"), io.BytesIO(json.dumps({
        "status": "success", "data": {"target_type": "item", "path": expected},
    }).encode())]
    with patch("urllib.request.urlopen", side_effect=replies) as send:
        with pytest.raises(RuntimeError, match="reconciliation"):
            store.publish("home", "v1")
        assert (store.data_root / "item/pending.json").exists()
        assert store.list("global")["active_version"] == "v1"
        assert [call.kwargs["timeout"] for call in send.call_args_list] == [60, 10]
        assert json.loads(send.call_args_list[0].args[0].data)["model"] == expected


def test_unknown_commit_retains_intent_until_both_artifacts_match(tmp_path, monkeypatch):
    import pytest
    from rec_console.infrastructure.client import rank_engine as releases

    artifact(tmp_path, "home", "v1")
    store = ModelReleaseStore(tmp_path, tmp_path / "data")
    sent = {}
    live = {}

    def request(url, **kwargs):
        if url.endswith("/load"):
            sent.update(kwargs["payload"])
            return {"status": "fail", "code": 1008, "message": "PUBLICATION_UNKNOWN"}
        return {"status": "success", "data": live}

    monkeypatch.setattr(releases, "request_json", request)
    with pytest.raises(RuntimeError, match="reconciliation"):
        store.publish("home", "v1")
    assert sent["target_type"] == "item"
    live.update(target_type="item", path=sent["model"], runtime_revision=7)
    assert store.list("global")["pending"]
    for field in ("model", "feature"):
        live["digests"] = {**sent["expected_digests"], field: "0" * 64}
        assert store.list("global")["pending"]
    live["digests"] = sent["expected_digests"]
    restarted = ModelReleaseStore(tmp_path, tmp_path / "data")
    assert restarted.list("global")["active"]["runtime_revision"] == 7
    assert restarted.list("global")["pending"] is None


def test_accepted_revision_must_match_and_retries_are_idempotent(tmp_path, monkeypatch):
    import pytest
    from rec_console.infrastructure.client import rank_engine as releases

    artifact(tmp_path, "home", "v1")
    store = ModelReleaseStore(tmp_path, tmp_path / "data")
    live = {}

    def request(url, **kwargs):
        if url.endswith("/load"):
            payload = kwargs["payload"]
            live.update(path=payload["model"], target_type="item", digests=payload["expected_digests"])
            return {"status": "success", "data": {**live, "runtime_revision": 4}}
        return {"status": "success", "data": live}

    monkeypatch.setattr(releases, "request_json", request)
    live["runtime_revision"] = 2
    with pytest.raises(RuntimeError, match="pending"):
        store.publish("home", "v1")
    assert store.list("global")["pending"]["runtime_revision"] == 4
    live["runtime_revision"] = 4
    assert store.list("global")["active_version"] == "v1"
    assert store.publish("home", "v1")["active_version"] == "v1"
    assert len(list((store.data_root / "item/history").glob("*.json"))) == 1


def test_definitive_rejection_does_not_leave_pending_activation(tmp_path, monkeypatch):
    import pytest
    from rec_console.infrastructure.client import rank_engine as releases

    artifact(tmp_path, "home", "v1")
    store = ModelReleaseStore(tmp_path, tmp_path / "data")
    for code in (1003, 1006, 1007):
        monkeypatch.setattr(releases, "request_json", lambda *a, **k: {
            "status": "fail", "code": code, "message": "rejected",
        })
        with pytest.raises(releases.ActivationRejected):
            store.publish("home", "v1")
        assert store.list("global")["pending"] is None


def test_sql_metadata_keeps_manifests_on_the_artifact_volume(database):
    artifacts = database / "volume"
    data = database
    for version in ("a", "b"):
        artifact(artifacts, "home", version)
    store = FakeStore(artifacts, data)
    store.publish("home", "a")
    store.publish("home", "b")
    assert store.rollback("global")["active_version"] == "a"
    assert store._repo("item").sql
    assert not (store.data_root / "item/current.json").exists()
