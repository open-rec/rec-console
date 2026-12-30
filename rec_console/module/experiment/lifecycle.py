"""Transition one experiment revision and validate its traffic assignment."""

import time

from fastapi import HTTPException

from rec_console.config.settings import setting
from rec_console.infrastructure.client.rec_server import (
    RecServerClient,
    RecServerError,
)

ROOT = "/internal/serving-graph/"
LIVE = ("running", "promoted")


def check(condition, detail):
    if not condition:
        raise HTTPException(409, detail)


def now():
    return int(time.time() * 1000)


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


def replica_urls():
    peers = setting("OPENREC_FACT_REPLICAS").split(",")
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


class Lifecycle:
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
            report = self.repository.report(plan)
            check(report is not None, "尚无报表")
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
