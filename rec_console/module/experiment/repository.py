"""One experiment per row, immutable revisions and watermarked reports."""

import json

from rec_console.infrastructure.database import metadata, records
from rec_console.infrastructure.database.connection import query
from rec_console.infrastructure.files import write_json
from rec_console.module.runtime.repository import Releases


class Experiments:
    def __init__(self, root):
        self.root = root
        self.registry = root / "registry.json"
        self.pending = root / "pending.json"
        self.plans = Releases("plans", "item", root)
        self.sql = bool(metadata.url())

    def load(self):
        if not self.sql:
            return (json.loads(self.registry.read_text())
                    if self.registry.exists() else {})
        with metadata.connection() as db:
            return {key: json.loads(body) for key, body in db.execute(
                "SELECT ab_id,body FROM console_experiments ORDER BY ab_id")}

    def prepare(self, rows, generation):
        if not self.sql:
            write_json(self.pending, rows)
            return
        self.plans.begin("install", dict(version=str(generation), rows=rows))

    def waiting(self):
        if not self.sql:
            return (json.loads(self.pending.read_text())
                    if self.pending.exists() else None)
        intent = self.plans.pending()
        return intent and intent["rows"]

    def reject(self):
        if self.sql:
            self.plans.reject(self.plans.pending())
        else:
            self.pending.unlink(missing_ok=True)

    def save(self, rows, catalog=None):
        if not self.sql:
            write_json(self.registry, rows)
            if catalog is not None:
                self.pending.unlink(missing_ok=True)
            return
        intent = self.plans.pending() if catalog is not None else None
        with metadata.atomic() as db:
            previous = dict(db.execute(
                "SELECT ab_id,body FROM console_experiments"))
            for key, row in rows.items():
                if key not in previous or json.loads(previous[key]) != row:
                    records.experiment(db, key, row)
                    records.experiment_versions(db, key, row)
            if intent:
                current = dict(version=str(catalog["generation"]),
                               plans=catalog["plans"])
                self.plans.finish(db, intent, current)
                records.confirm(db, *self.plans.scope, current)

    def report(self, plan, name="latest"):
        key, revision = plan["ab_id"], plan["revision"]
        if not self.sql:
            path = self.root / key / str(revision) / (name + ".json")
            return json.loads(path.read_text()) if path.exists() else None
        with metadata.connection() as db:
            row = query(db, "SELECT body FROM console_reports WHERE "
                        "ab_id=? AND revision=? AND report_id=?",
                        (key, revision, name)).fetchone()
            return json.loads(row[0]) if row else None

    def batches(self, plan):
        key, revision = plan["ab_id"], plan["revision"]
        if not self.sql:
            root = self.root / key / str(revision)
            return sorted([p.stem for p in root.glob("batch-*.json")],
                          reverse=True)
        with metadata.connection() as db:
            return [r[0] for r in query(db, """
                SELECT report_id FROM console_reports WHERE ab_id=?
                AND revision=? AND report_id <> 'latest'
                ORDER BY as_of DESC, report_id DESC
            """, (key, revision))]

    def save_report(self, plan, report):
        key, revision = plan["ab_id"], plan["revision"]
        if self.sql:
            with metadata.atomic() as db:
                for name in (report["id"], "latest"):
                    records.report(db, key, revision, name, report)
            return
        root = self.root / key / str(revision)
        write_json(root / (report["id"] + ".json"), report)
        if (self.report(plan) or {}).get("asOf", 0) <= report["asOf"]:
            write_json(root / "latest.json", report)
