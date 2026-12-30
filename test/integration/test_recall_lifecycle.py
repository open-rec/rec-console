"""Opt-in ES integration: use only a unique temporary recall namespace."""

import os
import uuid

import pytest
from elasticsearch import ApiError, Elasticsearch

from rec_console.module.recall.service import RecallIndexManager


@pytest.mark.skipif(not os.getenv("OPENREC_TEST_ES_URL"), reason="requires Elasticsearch")
@pytest.mark.parametrize("algorithm", ["hot", "new"])
def test_publication_rollback_and_retention_with_real_elasticsearch(database, algorithm):
    client = Elasticsearch(
        os.environ["OPENREC_TEST_ES_URL"],
        basic_auth=(os.getenv("OPENREC_TEST_ES_USER", "elastic"),
                    os.getenv("OPENREC_TEST_ES_PASSWORD", "openrec-es-password")),
        verify_certs=False,
    )
    prefix = "openrec-audit-" + uuid.uuid4().hex
    manager = RecallIndexManager(client, prefix=prefix, data_root=database)
    created = []

    def prepare(day, write=True):
        index = manager.prepare(algorithm, "2026-09-%02d" % day)["index"]
        created.append(index)
        if write:
            client.index(index=index, id="one", document={"scene": "test", "item": "1", "score": 1.0})
        return index

    try:
        if algorithm == "new":
            live = f"{prefix}-new-live"
            client.indices.create(index=live)
            created.append(live)
            client.index(index=live, id="one", document={"item": "1", "enabled": False})
        first = prepare(19)
        manager.activate(algorithm, first, 1)
        second = prepare(20)
        manager.activate(algorithm, second, 1)
        staging = prepare(21, write=False)
        listing = manager.list_indexes(algorithm)
        assert listing["alias"] == manager.alias_name(algorithm)
        assert listing["rollback_target"] == first
        active = next(row for row in listing["releases"] if row["active"])
        assert active["expected_documents"] == active["documents"] == 1
        assert active["activated_at"]
        assert manager.rollback(algorithm)["index"] == first
        with pytest.raises(ValueError, match="not retained"):
            manager.switch(algorithm, staging)
        assert manager.prepare(algorithm, "2026-09-20")["writable"] is False
        with pytest.raises(ApiError) as error:
            client.index(index=second, id="two", document={"item": "2"})
        assert error.value.status_code == 403
        newest = prepare(22)
        manager.activate(algorithm, newest, 1)
        assert client.indices.exists(index=first)
        assert client.indices.exists(index=staging)
        assert not client.indices.exists(index=second)
        assert manager.rollback(algorithm)["index"] == first
        from rec_console.module.runtime.queries import publications
        state = publications("recall", manager.alias_name(algorithm), 20)
        assert state["current"]["version"] == first
        assert state["pending"] is None
        assert [x["action"] for x in state["history"]] == [
            "rollback", "activate", "rollback", "activate", "activate"]
        if algorithm == "new":
            assert live not in manager.list_indexes(algorithm)["indexes"]
            assert client.get(index=live, id="one")["_source"]["enabled"] is False
            client.index(index=live, id="two", document={"item": "2", "enabled": True})
    finally:
        for index in created:
            client.indices.delete(index=index, ignore_unavailable=True)
        client.close()
