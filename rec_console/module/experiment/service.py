"""Coordinate the experiment registry with rec-server plan generations."""

import secrets

from fastapi import HTTPException

from rec_console.infrastructure.client.rec_server import RecServerError
from rec_console.module.experiment.lifecycle import (
    ROOT,
    Lifecycle,
    active,
    by_id,
    check,
    now,
    snapshot,
)
from rec_console.module.experiment.repository import Experiments
from rec_console.module.runtime.lifecycle import reconcile_overview
from rec_console.module.runtime.service import ServingGraphStore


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


def view(row):
    return {k: v for k, v in row.items() if k not in (
        "graphs", "history", "keys")} | {
        "revisions": [*row["history"], str(row["plan"]["revision"])]}


class Registry(Lifecycle):
    def __init__(self, store=None):
        self.store = store or ServingGraphStore()
        self.client = self.store.client
        self.repository = Experiments(self.store.root.parent / "experiments")

    def catalog(self):
        return self.client._request("GET", ROOT + "plans")

    def overview(self):
        status = self.client.current()
        reconcile_overview(self.store.root, status)
        return status

    def load(self):
        db = self.repository.load()
        desired = self.repository.waiting()
        if desired is not None:
            result = self.catalog()
            check(by_id(result["plans"]) == active(desired),
                  "存在未确认发布，请核对服务端状态")
            self.repository.save(desired, result)
            db = desired
        return db

    def publish(self, db, catalog, user):
        self.repository.prepare(db, catalog["generation"])
        data = dict(expected=catalog["generation"], sampleUser=user,
                    plans=list(active(db).values()))
        try:
            result = self.client._request("PUT", ROOT + "plans", data)
        except RecServerError as e:
            if e.status in (400, 401, 403, 409, 422):
                self.repository.reject()
                raise HTTPException(409, e.payload.get("msg") or str(e)) from e
            raise
        check(by_id(result["plans"]) == active(db), "服务端未确认计划")
        self.repository.save(db, result)

    def revision(self, ab_id, revision):
        row = find(self.load(), ab_id)
        if revision == row["plan"]["revision"]:
            return row
        if str(revision) not in row["history"]:
            raise HTTPException(404, "修订不存在")
        return row["history"][str(revision)]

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
            self.repository.save(db)
        return result
