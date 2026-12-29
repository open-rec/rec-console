"""Experiment registry. Only confirmed snapshots serve traffic."""

import os
import secrets
import threading
import time
from copy import deepcopy
from datetime import datetime, timezone
from typing import Literal
from uuid import uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from rec_console.infrastructure import metadata
from rec_console.module.analytics.client import AnalyticsClient
from rec_console.module.serving.metrics import compare, standalone
from rec_console.module.serving.service import (
    RecServerClient,
    RecServerError,
    ServingGraphStore,
)

router = APIRouter(prefix="/api/experiments")
lock = threading.RLock()
ROOT = "/internal/serving-graph/"
LIVE = ("running", "promoted")


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Definition(Input):
    name: str = Field(min_length=1, max_length=80)
    owner: str = Field(min_length=1, max_length=80)
    hypothesis: str = Field(min_length=1, max_length=500)
    scene: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    attribute: str = Field(
        default="", pattern=r"^([a-zA-Z][a-zA-Z0-9_]{0,63})?$")
    value: str = Field(default="", max_length=128)
    trafficBps: int = Field(default=1000, ge=1, le=10000)
    bWeightBps: int = Field(default=5000, ge=1, le=9999)
    a: str = "default"
    b: str = "default"
    minUsers: int = Field(default=1000, ge=100, le=100000000)
    minLiftBps: int = Field(default=0, ge=0, le=10000)
    maxP99: int = Field(default=1000, gt=0)
    hours: int = Field(default=24, ge=1, le=2160)


class Create(Input):
    key: str = Field(min_length=1, max_length=128)
    definition: Definition


class Action(Input):
    key: str = Field(min_length=1, max_length=128)
    expectedRevision: int
    expectedVersion: int
    action: Literal["start", "pause", "stop", "revise", "rename",
                    "promote", "rollback", "restore"]
    actor: str = Field(min_length=1, max_length=80)
    reason: str = Field(min_length=1, max_length=500)
    sampleUser: str = Field(default="user_0", min_length=1, max_length=128)
    name: str = Field(default="", max_length=80)
    definition: Definition | None = None
    reportId: str = ""
    watermarkConfirmed: bool = False


class Preview(Input):
    userId: str = Field(min_length=1, max_length=128)
    scene: str
    params: dict[str, str] = Field(default_factory=dict)


def check(condition, detail):
    if not condition:
        raise HTTPException(409, detail)


def now():
    return int(time.time() * 1000)


def day(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc).date().isoformat()


def find(db, ab_id):
    if ab_id not in db:
        raise HTTPException(404, "实验不存在")
    return db[ab_id]


def allocate_ab_id(db):
    # Stopped experiments still own their reports and assignments.
    for _ in range(16):
        candidate = secrets.token_hex(4)
        if candidate not in db:
            return candidate
    raise HTTPException(503, "实验 ID 分配失败，请重试")


def active(db):
    return {k: dict(v["plan"], promoted=v["state"] == "promoted")
            for k, v in db.items() if v["state"] in LIVE}


def by_id(rows):
    return {p["ab_id"]: p for p in rows}


def snapshot(store, ab_id, revision, definition):
    cfg = definition.model_dump()
    check(bool(cfg["attribute"]) == bool(cfg["value"]), "人群条件需要名称和值")
    status = store.client.current()
    reserved = {"targetType", "placement", "group_id", "ab_id", "ab",
                status["routing"]["param"]}
    check(cfg["attribute"] not in reserved, "人群参数与路由或系统字段冲突")
    runtime = status["experiments"]
    plan = dict(ab_id=ab_id, revision=revision, placement="guess",
                promoted=False)
    for key in ("name", "scene", "trafficBps", "bWeightBps",
                "attribute", "value"):
        plan[key] = cfg[key]
    graphs = {}
    for arm in ("a", "b"):
        name = cfg[arm]
        target = runtime.get(name, {})
        check(target.get("enabled") and target.get("checksum")
              and target.get("version") != "draft", "方案未发布或未启用")
        plan[arm] = dict(runtime=name, checksum=target["checksum"],
                         version=target["version"])
        graphs[arm] = target["graph"]
    return dict(plan=plan, definition=cfg, graphs=graphs,
                state="draft", started=None, stopped=None,
                activeMs=0, resumed=None, interrupted=False)


def view(row):
    return {k: v for k, v in row.items() if k not in (
        "graphs", "history", "keys")} | {
        "revisions": [*row["history"], str(row["plan"]["revision"])]}


def replica_urls():
    peers = os.getenv("OPENREC_FACT_REPLICAS", "").split(",")
    urls = {base.strip().rstrip("/") for base in peers}
    return sorted(urls - {""})


def replica_sync(catalog):
    """Compare published plans with the plans on each replica."""
    urls = replica_urls()
    if not urls:
        return None
    matched = unavailable = 0
    for base in urls:
        try:
            actual = RecServerClient(base, timeout=1)._request(
                "GET", ROOT + "plans")
        except RecServerError:
            unavailable += 1
        else:
            matched += int(actual == catalog)
    return dict(total=len(urls), matched=matched, unavailable=unavailable)


def delivery(client):
    # A load-balanced GET only observes one replica's durable outbox.
    urls = replica_urls()
    if not urls:
        return client._request("GET", ROOT + "facts")
    results = [RecServerClient(base)._request("GET", ROOT + "facts")
               for base in urls]
    check(all(row["cluster"] for row in results), "实例运行模式不一致")
    return {"cluster": True, "rows": [],
            "lost": sum(row["lost"] for row in results),
            "pending": sum(row["pending"] for row in results)}


def delivery_ready(client):
    facts = delivery(client)
    return not facts["lost"] and not facts.get("pending")


class Registry:
    def __init__(self, store=None):
        self.store = store or ServingGraphStore()
        self.client = self.store.client
        self.root = self.store.root.parent / "experiments"
        self.path = self.root / "registry.json"
        self.pending = self.root / "pending.json"

    def catalog(self):
        return self.client._request("GET", ROOT + "plans")

    def load(self):
        db = self.store._read(self.path) if metadata.exists(self.path) else {}
        if metadata.exists(self.pending):
            desired = self.store._read(self.pending)
            actual = by_id(self.catalog()["plans"])
            if actual == active(desired):
                self.store._write(self.path, desired)
                db = desired
            else:
                check(actual == active(db) or not actual,
                      "存在未确认发布，请核对服务端状态")
            metadata.remove(self.pending)
        return db

    def publish(self, db, catalog, user):
        self.store._write(self.pending, db)
        data = dict(expected=catalog["generation"], sampleUser=user,
                    plans=list(active(db).values()))
        try:
            result = self.client._request("PUT", ROOT + "plans", data)
        except RecServerError as e:
            if e.status == 409:
                metadata.remove(self.pending)
                raise HTTPException(409, e.payload.get("msg") or str(e)) from e
            raise
        check(by_id(result["plans"]) == active(db), "服务端未确认计划")
        self.store._write(self.path, db)
        metadata.remove(self.pending)

    def revision(self, ab_id, revision):
        row = find(self.load(), ab_id)
        if revision == row["plan"]["revision"]:
            return row
        if str(revision) not in row["history"]:
            raise HTTPException(404, "修订不存在")
        return row["history"][str(revision)]

    def report_path(self, plan):
        return self.root / plan["ab_id"] / str(plan["revision"])

    def mutate(self, ab_id, op):
        db = self.load()
        for key, existing in db.items():
            prior = existing["keys"].get(op.key)
            if prior:
                check((ab_id or key) == key and
                      prior["input"] == op.model_dump(), "幂等键已使用")
                return prior["result"]
        if ab_id is None:
            ab_id = allocate_ab_id(db)
            row = snapshot(self.store, ab_id, 1, op.definition)
            row.update(history={}, audit=[], keys={}, version=0)
            db[ab_id] = row
            actor, reason, action = op.definition.owner, "创建实验", "create"
            catalog = None
        else:
            row = find(db, ab_id)
            check(op.expectedRevision == row["plan"]["revision"]
                  and op.expectedVersion == row["version"], "版本已变化，请刷新")
            actor, reason, action = op.actor, op.reason, op.action
            catalog = self.transition(db, row, op)
        row["version"] += 1
        row["audit"].append(dict(at=now(), revision=row["plan"]["revision"],
                                 action=action, actor=actor, reason=reason,
                                 reportId=getattr(op, "reportId", "")))
        result = dict(ab_id=ab_id, version=row["version"],
                      revision=row["plan"]["revision"], state=row["state"])
        row["keys"][op.key] = dict(input=op.model_dump(), result=result)
        if catalog is not None:
            self.publish(db, catalog, op.sampleUser)
        else:
            self.store._write(self.path, db)
        return result

    def transition(self, db, row, op):
        action, state, plan = op.action, row["state"], row["plan"]
        allowed = {
            "draft": ("start", "revise", "rename", "stop"),
            "running": ("pause", "stop", "rename", "restore"),
            "paused": ("start", "stop", "revise", "rename"),
            "stopped": ("promote", "revise"),
            "promoted": ("rollback", "restore"),
        }
        check(action in allowed[state], "当前状态不支持该操作")
        catalog = None
        if state == "running" and action in ("pause", "stop"):
            resumed = row.get("resumed") or row["started"]
            row["activeMs"] = row.get("activeMs", 0) + now() - resumed
            row["resumed"] = None
        if state in LIVE or action in ("promote", "start"):
            catalog = self.catalog()
            actual = by_id(catalog["plans"])
            if not actual and state in LIVE:
                for other in db.values():
                    if other["state"] == "running":
                        other["interrupted"] = True
            if action == "restore":
                check(not actual, "只能恢复空的服务实例")
                for p in active(db).values():
                    for ref in (p["a"], p["b"]):
                        name = ref["runtime"]
                        if name not in self.client.current()["experiments"]:
                            self.store.set_experiment_enabled(name, True)
            elif not actual and action in ("pause", "stop", "rollback"):
                # Fail closed after an instance restart.
                catalog = None
            else:
                check(actual == active(db), "生效计划与控制台不一致，请先恢复")
        if action == "revise":
            check(op.definition is not None, "需要实验配置")
            old = {k: row[k] for k in (
                "graphs", "definition", "plan", "started", "stopped", "state")}
            old.update(activeMs=row.get("activeMs", 0),
                       interrupted=row.get("interrupted", False))
            if state == "paused":
                old["stopped"] = now()
            row["history"][str(plan["revision"])] = old
            row.update(snapshot(self.store, plan["ab_id"],
                                plan["revision"] + 1, op.definition))
        elif action == "rename":
            check(op.name, "名称不能为空")
            plan["name"] = row["definition"]["name"] = op.name
        elif action == "start":
            row["state"] = "running"
            row["resumed"] = now()
            row["started"] = row["started"] or now()
        elif action == "pause":
            row["state"] = "paused"
        elif action == "stop":
            row.update(state="stopped", stopped=now())
        elif action == "promote":
            path = self.report_path(plan) / "latest.json"
            check(metadata.exists(path), "尚无报表")
            report = self.store._read(path)
            check(report["id"] == op.reportId and not report["blockers"]
                  and not row.get("interrupted")
                  and report["plan"] == plan
                  and op.watermarkConfirmed
                  and report["asOf"] >= row["stopped"]
                  and delivery_ready(self.client),
                  "报表已变更、质量未达标或输入水位尚未确认")
            row["state"] = "promoted"
        elif action == "rollback":
            row["state"] = "stopped"
        return catalog


@router.get("")
def index():
    with lock, metadata.writer():
        store = Registry()
        db = store.load()
        status = store.client.current()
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
    with lock, metadata.writer():
        return Registry().mutate(None, body)


@router.post("/{ab_id}/actions")
def change(ab_id: str, body: Action):
    with lock, metadata.writer():
        return Registry().mutate(ab_id, body)


@router.post("/{ab_id}/preview")
def preview(ab_id: str, body: Preview):
    store = Registry()
    with lock, metadata.writer():
        find(store.load(), ab_id)
    data = body.model_dump()
    data["params"]["placement"] = "guess"
    context = store.client._request("POST", ROOT + "plans/preview", data)
    return dict(context=context, matched=context.get("ab_id") == ab_id)


@router.get("/{ab_id}/revisions/{revision}")
def revision_details(ab_id: str, revision: int):
    with lock, metadata.writer():
        row = Registry().revision(ab_id, revision)
        return {key: row[key] for key in (
            "plan", "graphs", "started", "stopped", "definition")}


@router.get("/{ab_id}/reports")
def reports(ab_id: str, revision: int, report_id: str = "latest"):
    with lock, metadata.writer():
        store = Registry()
        row = store.revision(ab_id, revision)
        root = store.report_path(row["plan"])
        files = sorted(metadata.documents(root, "batch-*.json"), reverse=True)
        batches = [p.stem for p in files]
        check(report_id == "latest" or report_id in batches, "报表不存在")
        path = root / (report_id + ".json")
        return dict(batches=batches, report=store.store._read(path)
                    if metadata.exists(path) else None)


@router.post("/{ab_id}/reports")
def refresh(ab_id: str, revision: int):
    with lock, metadata.writer():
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
    root = store.report_path(plan)
    with lock, metadata.writer():
        store.store._write(root / (report["id"] + ".json"), report)
        latest = root / "latest.json"
        if (not metadata.exists(latest) or
                store.store._read(latest)["asOf"] <= as_of):
            store.store._write(latest, report)
    return report
