import re
from copy import deepcopy
from unittest.mock import patch

import pytest
from fastapi import HTTPException

from rec_console.module.experiment.service import Registry
from rec_console.module.experiment.schemas import Action, Create
from rec_console.module.experiment.metrics import compare, counts, standalone
from rec_console.module.runtime.service import ServingGraphStore


class Runtime:
    def __init__(self):
        self.plans = []
        self.version = 0
        self.timeout_after_change = False

    def current(self):
        return dict(routing={"param": "ab"}, experiments={
            k: dict(enabled=True, version="1", checksum=k, graph={"nodes": [k]})
            for k in ("default", "other")})

    def _request(self, method, path, body=None):
        if path.endswith("/facts"):
            return {"lost": 0}
        if method == "PUT":
            assert body["expected"] == self.version
            self.version += 1
            self.plans = deepcopy(body["plans"])
            if self.timeout_after_change:
                raise TimeoutError("lost acknowledgement")
        return {"plans": self.plans, "generation": self.version}


def operation(row, action, **kw):
    return Action(key=action+str(row["version"]), action=action, actor="owner",
                  reason="smoke", expectedRevision=row["plan"]["revision"],
                  expectedVersion=row["version"], **kw)


def test_lifecycle_recovers_after_missing_ack(tmp_path):
    verify_recovery(tmp_path)


def test_sql_recovers_after_missing_ack(database):
    verify_recovery(database)


def verify_recovery(tmp_path):
    runtime = Runtime()
    store = ServingGraphStore(client=runtime, data_dir=tmp_path)
    registry = Registry(store)
    req = Create(key="create", definition=dict(name="test", owner="user",
                 scene="s", hypothesis="A/B", b="other"))
    created = registry.mutate(None, req)
    identity = created["ab_id"]
    assert re.fullmatch("[0-9a-f]{8}", identity)
    assert created == registry.mutate(None, req)
    assert runtime.plans == []
    start = operation(registry.load()[identity], "start")
    runtime.timeout_after_change = True
    with pytest.raises(TimeoutError):
        registry.mutate(identity, start)
    runtime.timeout_after_change = False
    registry = Registry(store)
    assert registry.mutate(identity, start)["state"] == "running"
    assert runtime.version == 1
    row = registry.load()[identity]
    registry.mutate(identity, operation(row, "rename", name="renamed"))
    assert runtime.plans[0]["ab_id"] == identity
    with pytest.raises(HTTPException):
        registry.mutate(identity, operation(row, "stop"))
    for action in ("pause", "start", "pause"):
        registry.mutate(identity, operation(registry.load()[identity], action))
    assert not runtime.plans
    updated = registry.mutate(identity, operation(registry.load()[identity], "revise",
                              definition=req.definition.model_copy(update={"b": "default"})))
    assert updated["ab_id"] == identity and updated["revision"] == 2
    assert registry.revision(identity, 1)["graphs"]["b"] == {"nodes": ["other"]}
    assert registry.revision(identity, 2)["plan"]["b"]["runtime"] == "default"


def test_id_collisions_preserve_history_and_idempotency(tmp_path):
    registry = Registry(ServingGraphStore(client=Runtime(), data_dir=tmp_path))
    req = Create(key="first", definition=dict(name="test", owner="user",
                 scene="s", hypothesis="A/B"))
    with patch("rec_console.module.experiment.service.secrets.token_hex",
               side_effect=["00000001", "00000001", "0a1b2c3d"]):
        first = registry.mutate(None, req)
        assert first["ab_id"] == "00000001"
        registry.mutate("00000001", operation(registry.load()["00000001"], "stop"))
        assert registry.mutate(None, req) == first
        second = registry.mutate(None, req.model_copy(update={"key": "second"}))
        assert second["ab_id"] == "0a1b2c3d"
    before = registry.load()
    assert before["00000001"]["state"] == "stopped"
    with patch("rec_console.module.experiment.service.secrets.token_hex",
               return_value="0a1b2c3d"), pytest.raises(HTTPException) as err:
        registry.mutate(None, req.model_copy(update={"key": "third"}))
    assert err.value.status_code == 503
    assert registry.load() == before


def test_first_list_counts_failures_and_uses_original_position():
    base = dict(ab_id="id", revision=1, subject="p", scene="s", requestId="req",
                group_id="A", checksum="c", runtime="default", graphVersion="v")
    rows = [dict(base, kind="decision", traceId=t, loggedAt=ts)
            for t, ts in [("failed", 1000), ("served", 2000)]]
    rows += [dict(base, kind="outcome", traceId="served", loggedAt=2001, elapsedMs=1,
                  status="ok", items=["i"], degraded=False, timedOut=False)]
    def event(key, kind, when, pos=1):
        return dict(base, kind="event", type=kind, traceId="served", position=pos,
                    eventId=key, time=when, itemId="i")
    rows.extend([event("c", "click", 1803), event("e", "expose", 3), event("c", "click", 1803),
                 event("late", "click", 1804), event("wrong", "click", 4, 2),
                 event("dislike", "dislike", 4), dict(kind="retraction", eventId="dislike")])
    a = standalone(rows, base)["A"]
    assert (a["requests"], a["missing"], a["users"], a["converters"]) == (2, 1, 1, 0)
    assert (a["cards"], a["clicked"], a["invalid"], a["dislikes"]) == (1, 1, 2, 0)
    assert standalone(rows[1:], base)["A"]["converters"] == 1


def test_newcombe_interval_and_release_guards():
    groups = {name: dict(counts(), users=5000, cards=5000, requests=5000, converters=value)
              for name, value in [("A", 400), ("B", 440)]}
    plan = dict(a=dict(checksum="a"), b=dict(checksum="b"), bWeightBps=5000)
    policy = dict(minUsers=1000, maxP99=200, minLiftBps=0)
    def result(lost=0, cluster=True, mature=True):
        return compare(groups, plan, policy, lost, cluster, mature)
    assert result()["interval"] == pytest.approx([-.0029, .0189], abs=.0001)
    assert result()["blockers"]
    groups["B"]["converters"] = 600
    assert not result()["blockers"]
    for args in (dict(lost=1), dict(cluster=False), dict(mature=False)):
        assert result(**args)["blockers"]
    groups["B"]["users"] = 9000
    assert result()["srm"] < .001 and result()["blockers"]


def test_scoped_promotion_checks_latest_batch_and_rolls_back(tmp_path):
    client = Runtime()
    registry = Registry(ServingGraphStore(client=client, data_dir=tmp_path))
    created = registry.mutate(None, Create(key="create", definition=dict(
        name="test", owner="user", scene="s", hypothesis="A/B",
        attribute="channel", value="books", b="other")))
    identity = created["ab_id"]
    for action in ("start", "stop"):
        registry.mutate(identity, operation(registry.load()[identity], action))
    row = registry.load()[identity]
    latest = dict(id="batch2", blockers=[], asOf=row["stopped"], plan=row["plan"])
    registry.repository.save_report(row["plan"], latest)
    for batch, confirmed in [("batch1", True), ("batch2", False)]:
        with pytest.raises(HTTPException):
            registry.mutate(identity, operation(row, "promote", reportId=batch,
                                               watermarkConfirmed=confirmed))
    assert not client.plans
    registry.mutate(identity, operation(row, "promote", reportId="batch2", watermarkConfirmed=True))
    assert client.plans == [dict(row["plan"], promoted=True)]
    registry.mutate(identity, operation(registry.load()[identity], "rollback"))
    assert not client.plans
    assert registry.load()[identity]["state"] == "stopped"


def test_reports_keep_latest_watermark_per_revision(database):
    registry = Registry(ServingGraphStore(client=Runtime(), data_dir=database))
    repo = registry.repository
    plan = dict(ab_id="01234567", revision=1)
    for stamp in (2, 1):
        repo.save_report(plan, dict(id=f"batch-{stamp}", asOf=stamp))
    assert repo.batches(plan) == ["batch-2", "batch-1"]
    assert repo.report(plan)["asOf"] == 2
    assert repo.report(plan, "batch-1")["asOf"] == 1
    assert repo.report(dict(plan, revision=2)) is None
