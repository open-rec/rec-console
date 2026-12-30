"""HTTP entry points for online experiments and effect reports."""

import threading
from copy import deepcopy
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter

from rec_console.infrastructure.client.analytics import AnalyticsClient
from rec_console.infrastructure.lock.writer import writer
from rec_console.module.experiment.lifecycle import (
    ROOT,
    active,
    by_id,
    check,
    delivery,
    now,
    replica_sync,
)
from rec_console.module.experiment.metrics import compare, standalone
from rec_console.module.experiment.schemas import Action, Create, Preview
from rec_console.module.experiment.service import Registry, find, view

router = APIRouter(prefix="/api/experiments")
lock = threading.RLock()


def day(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc).date().isoformat()


@router.get("")
def index():
    with lock, writer():
        store = Registry()
        db = store.load()
        status = store.overview()
        published = store.catalog()
        catalog = by_id(published["plans"])
        result = dict(experiments=[view(row) for row in db.values()],
                      active=list(catalog), synced=active(db) == catalog,
                      routing=status["routing"],
                      runtimes={k: {f: v[f] for f in (
                          "version", "checksum", "enabled")}
            for k, v in status["experiments"].items()})
    # Never hold the publication lock while polling individual followers.
    result["replicaSync"] = replica_sync(published)
    return result


@router.post("")
def create(body: Create):
    with lock, writer():
        return Registry().mutate(None, body)


@router.post("/{ab_id}/actions")
def change(ab_id: str, body: Action):
    with lock, writer():
        return Registry().mutate(ab_id, body)


@router.post("/{ab_id}/preview")
def preview(ab_id: str, body: Preview):
    store = Registry()
    with lock, writer():
        find(store.load(), ab_id)
    data = body.model_dump()
    data["params"]["placement"] = "guess"
    context = store.client._request("POST", ROOT + "plans/preview", data)
    return dict(context=context, matched=context.get("ab_id") == ab_id)


@router.get("/{ab_id}/revisions/{revision}")
def revision_details(ab_id: str, revision: int):
    with lock, writer():
        row = Registry().revision(ab_id, revision)
        return {key: row[key] for key in (
            "plan", "graphs", "started", "stopped", "definition")}


@router.get("/{ab_id}/reports")
def reports(ab_id: str, revision: int, report_id: str = "latest"):
    with lock, writer():
        store = Registry()
        row = store.revision(ab_id, revision)
        batches = store.repository.batches(row["plan"])
        check(report_id == "latest" or report_id in batches, "报表不存在")
        return dict(batches=batches, report=store.repository.report(
            row["plan"], report_id))


@router.post("/{ab_id}/reports")
def refresh(ab_id: str, revision: int):
    with lock, writer():
        store = Registry()
        row = deepcopy(store.revision(ab_id, revision))
        check(row["started"], "当前修订尚未开始")
    plan, policy = row["plan"], row["definition"]
    as_of = now()
    facts = delivery(store.client)
    if facts["cluster"]:
        groups = AnalyticsClient().experiment(
            day(row["started"]), day(as_of), ab_id, revision)
    else:
        groups = standalone(facts["rows"], plan)
    # A card may become visible for 5 min, get a click for 30 more
    # and arrive up to 1 h late. Require manual watermark sign-off too.
    mature = bool(row["stopped"]
                  and row.get("activeMs", 0)
                  >= policy["hours"] * 3600000
                  and as_of >= row["stopped"] + 5700000)
    report = compare(groups, plan, policy, facts["lost"],
                     facts["cluster"], mature)
    if facts.get("pending"):
        report["blockers"].append("实验记录尚未全部送达，请等待补发后重新计算")
    if row.get("interrupted"):
        report["blockers"].append("运行实例曾中断，请在新修订中重新验证")
    report.update(id=f"batch-{as_of}-{uuid4().hex}", asOf=as_of,
                  definition=policy, plan=plan, started=row["started"],
                  stopped=row["stopped"], metricVersion="first-list-v1")
    with lock, writer():
        store.repository.save_report(plan, report)
    return report
