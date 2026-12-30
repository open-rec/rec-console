import json

import pytest

from rec_console.module.airflow.dag_config import (
    DEFAULT_DAILY_RECALL,
    DEFAULT_DAILY_USER_RECALL,
    DagConfigStore,
)


def test_publish_and_rollback_versioned_daily_config(tmp_path):
    store = DagConfigStore(tmp_path / "data", tmp_path / "published")
    first = store.publish(DEFAULT_DAILY_RECALL)
    changed = dict(DEFAULT_DAILY_RECALL, schedule="30 3 * * *", algorithms=["hot", "item_cf_i2i"])
    second = store.publish(changed)
    assert store.current()["version"] == second["version"]
    assert json.loads((tmp_path / "published" / "openrec_daily_recall.json").read_text()) \
        ["schedule"] == "30 3 * * *"
    rolled_back = store.rollback()
    assert rolled_back["version"] == first["version"]
    assert store.current()["config"]["algorithms"] == [
        "hot", "new", "item_cf_i2i", "content_i2i", "user_cf_u2i", "item_seq_emb",
        "text_search"]


@pytest.mark.parametrize("change", [
    {"schedule": "not-cron"}, {"algorithms": []}, {"algorithms": ["unknown"]},
    {"default_revision": "1"}, {"max_index_versions": 1}, {"retries": 11},
])
def test_rejects_invalid_daily_config(change, tmp_path):
    store = DagConfigStore(tmp_path / "data", tmp_path / "published")
    with pytest.raises(ValueError):
        store.publish(dict(DEFAULT_DAILY_RECALL, **change))


def test_user_recall_config_has_independent_version_and_publish_file(tmp_path):
    store = DagConfigStore(tmp_path / "data", tmp_path / "published",
                           "openrec_daily_user_recall")
    release = store.publish(DEFAULT_DAILY_USER_RECALL)
    assert store.current()["version"] == release["version"]
    published = json.loads((tmp_path / "published" /
                            "openrec_daily_user_recall.json").read_text())
    assert published["algorithms"] == ["user_cf_u2u", "content_u2u", "user_als_u2u", "text_search"]


def test_user_recall_config_rejects_item_algorithms(tmp_path):
    store = DagConfigStore(tmp_path / "data", tmp_path / "published",
                           "openrec_daily_user_recall")
    with pytest.raises(ValueError):
        store.publish(dict(DEFAULT_DAILY_USER_RECALL, algorithms=["item_cf_i2i"]))


def test_title_embeddings_are_opt_in(tmp_path):
    store = DagConfigStore(tmp_path / "data", tmp_path / "published")
    assert "query_title_emb" not in store.current()["config"]["algorithms"]
    config = dict(DEFAULT_DAILY_RECALL, algorithms=["query_title_emb"])
    store.publish(config)
    assert store.current()["config"]["algorithms"] == ["query_title_emb"]


@pytest.mark.parametrize("dag_id", ["openrec_daily_recall", "openrec_daily_user_recall"])
def test_config_and_execution_share_the_selected_dag(tmp_path, monkeypatch, dag_id):
    from rec_console.module.airflow import router

    monkeypatch.setenv("REC_CONSOLE_DATA_DIR", str(tmp_path / "history"))
    monkeypatch.setenv("DAG_CONFIG_DIR", str(tmp_path / "published"))
    reparsed = []

    class Airflow:
        def reparse(self, name):
            reparsed.append(name)
            if len(reparsed) == 2:
                raise router.AirflowError("offline")

        def dag(self, name):
            return {"dag_id": name}

        def dag_tasks(self, name):
            return {"tasks": []}

    monkeypatch.setattr(router, "AirflowClient", Airflow)
    user = dag_id == "openrec_daily_user_recall"
    publish = router.publish_daily_user_recall_config if user else router.publish_daily_recall_config
    rollback = router.rollback_daily_user_recall_config if user else router.rollback_daily_recall_config
    config = router.airflow_dag(dag_id)["config"]["config"]
    first = publish(router.DailyRecallConfigRequest(**config))
    assert first["airflow_reparse"] == "requested"
    second = publish(router.DailyRecallConfigRequest(**dict(config, retries=5)))
    assert second["airflow_reparse"] == "pending"
    assert router.airflow_dag(dag_id)["config"]["version"] == second["version"]
    restored = rollback(router.ConfigRollbackRequest())
    assert restored["version"] == first["version"]
    assert reparsed == [dag_id] * 3
    assert router.airflow_dag("openrec_rank_model")["config"] is None


@pytest.mark.parametrize("dag_id", ["openrec_daily_recall", "openrec_daily_user_recall"])
def test_catalog_limits_and_defaults_apply_to_both_targets(tmp_path, dag_id):
    from rec_console.module.catalog.workflows import DEFAULTS, LIMITS

    store = DagConfigStore(tmp_path / "history", tmp_path / "published", dag_id)
    initial = store.current()["config"]
    initial["algorithms"].clear()
    assert store.current()["config"]["algorithms"]
    for field, (low, high) in LIMITS.items():
        assert low <= DEFAULTS[dag_id][field] <= high
        for value in (low, high):
            assert store.validate({field: value}, dag_id)[field] == value
        for value in (low - 1, high + 1):
            with pytest.raises(ValueError, match=field):
                store.validate({field: value}, dag_id)


def test_recover_after_replacing_dag_file_before_commit(database, monkeypatch):
    store = DagConfigStore(database, database / "published")
    first = store.publish(DEFAULT_DAILY_RECALL)
    def crash(*args):
        raise OSError("commit interrupted")
    monkeypatch.setattr(store.repo, "accept", crash)
    with pytest.raises(OSError):
        store.publish(dict(DEFAULT_DAILY_RECALL, schedule="45 3 * * *"))
    assert store.repo.current()["version"] == first["version"]
    pending = store.repo.pending()
    assert pending["config"] == json.loads(store.path.read_text())
    restored = DagConfigStore(database, database / "published")
    assert restored.current()["version"] == pending["version"]
    assert not restored.repo.pending()
    assert restored.rollback()["version"] == first["version"]
    assert restored.current()["file_synced"]
    assert len(restored.history()) == 2
