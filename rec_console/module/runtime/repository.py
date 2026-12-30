"""Publication intent, confirmed state and history for one resource."""

import json
from pathlib import Path
from uuid import uuid4

from rec_console.infrastructure import audit
from rec_console.infrastructure.database import metadata, records
from rec_console.infrastructure.database.connection import query
from rec_console.infrastructure.files import write_json


class PendingConflict(RuntimeError):
    """A previous write still needs a positive acknowledgement."""


class Releases:
    def __init__(self, kind, resource, root):
        self.kind = kind
        self.resource = resource
        self.scope = (kind, resource)
        self.root = root
        self.sql = bool(metadata.url())

    @staticmethod
    def pending_resources(kind, directory):
        if not metadata.url():
            return [p.parent.name for p in directory.glob("*/pending.json")]
        with metadata.connection() as db:
            rows = query(db, '''
                SELECT resource FROM console_operations
                WHERE kind=? AND status='PENDING'
            ''', (kind,))
            return [row[0] for row in rows]

    def _file(self, name):
        path = self.root / name
        return json.loads(path.read_text()) if path.exists() else None

    def current(self):
        if not self.sql:
            return self._file("current.json")
        with metadata.connection() as db:
            row = query(db, "SELECT body FROM console_runtime WHERE "
                        "kind=? AND resource=?", self.scope).fetchone()
            return json.loads(row[0]) if row else None

    def pending(self):
        if not self.sql:
            return self._file("pending.json")
        with metadata.connection() as db:
            row = query(db, """
                SELECT id,action,payload FROM console_operations
                WHERE kind=? AND resource=? AND status='PENDING'
            """, self.scope).fetchone()
            if row:
                return dict(json.loads(row[2]), operation_id=row[0],
                            operation=row[1])

    def begin(self, action, item):
        if self.pending():
            raise PendingConflict("存在待确认的发布，请先核对在线版本")
        key = uuid4().hex
        intent = dict(item, operation_id=key, operation=action)
        if self.sql:
            with metadata.atomic() as db:
                records.operation(db, *self.scope, action, intent, key=key,
                                  actor=audit.actor.get(),
                                  reason=audit.reason.get())
        else:
            write_json(self.root / "pending.json", intent)
        return intent

    def update(self, intent):
        if not self.sql:
            write_json(self.root / "pending.json", intent)
            return
        with metadata.atomic() as db:
            self._update(db, intent, "PENDING")

    def _update(self, db, intent, status):
        changed = query(db, """
            UPDATE console_operations SET status=?, finished_at=?, payload=?,
                   version=?
            WHERE kind=? AND resource=? AND id=? AND status='PENDING'
        """, (status, None if status == "PENDING" else records.now(),
              records.encode(intent), records.identity(self.kind, intent),
              *self.scope, intent["operation_id"]))
        if changed.rowcount != 1:
            raise PendingConflict("发布状态已经变化，请刷新")

    def finish(self, db, intent, item):
        self._update(db, dict(item, operation_id=intent["operation_id"]),
                     "CONFIRMED")

    def reject(self, intent):
        if self.sql:
            with metadata.atomic() as db:
                self._update(db, intent, "REJECTED")
        else:
            (self.root / "pending.json").unlink(missing_ok=True)

    def accept(self, item, intent=None):
        """Commit history, confirmation and the runtime pointer together."""
        if not self.sql:
            if self.kind in ("dag", "graph"):
                name = item["version"] + ".json"
                if name != Path(name).name or name == ".json":
                    raise ValueError("invalid release name")
                if not (self.root / "history" / name).is_file():
                    write_json(self.root / "history" / name, item)
            write_json(self.root / "current.json", item)
            if intent:
                (self.root / "pending.json").unlink(missing_ok=True)
            return
        with metadata.atomic() as db:
            version = records.identity(self.kind, item)
            if intent:
                self.finish(db, intent, item)
            else:
                records.operation(db, *self.scope, "observe", item,
                                  status="CONFIRMED", actor="system")
            self._register(db, version, item, intent)
            records.confirm(db, *self.scope, item)

    def _register(self, db, version, item, intent):
        if intent and intent["operation"] in ("rollback", "restore"):
            return
        records.register(db, *self.scope, version, "console", item)

    def history(self, version=None, limit=20):
        if not self.sql:
            files = (self.root / "history").glob("*.json")
            values = [json.loads(p.read_text()) for p in files
                      if version is None or p.stem == version]

            def timestamp(value):
                return (value.get("activated_at") or value.get("published_at")
                        or value["version"])
            return sorted(values, key=timestamp, reverse=True)[:limit]
        with metadata.connection() as db:
            sql = """
                SELECT definition FROM (
                  SELECT definition,registered_at,ROW_NUMBER() OVER (
                    PARTITION BY version ORDER BY registered_at DESC,digest
                  ) AS position FROM console_catalog
                  WHERE kind=? AND resource=?
            """
            args = self.scope
            if version is not None:
                sql += " AND version=?"
                args += (version,)
            sql += (") AS versions WHERE position=1 "
                    "ORDER BY registered_at DESC LIMIT ?")
            rows = query(db, sql, (*args, limit))
            return [json.loads(row[0]) for row in rows]

    def observe(self, version, checksum):
        if self.sql:
            with metadata.connection() as db:
                query(db, """
                    UPDATE console_runtime SET observed_version=?,
                    observed_digest=?,observed_at=? WHERE kind=? AND resource=?
                """, (version, checksum, records.now(), *self.scope))

    def status(self, version, checksum=None):
        current = self.current() or {}
        pending = self.pending()
        desired = pending or current
        wanted = records.identity(self.kind, desired) if desired else None
        matched = version == wanted and (
            not checksum or not current
            or records.checksum(current) == checksum)
        status = "ACTIVE" if matched else "DRIFT"
        if not desired and version == "draft":
            status = "DRAFT"
        elif not desired:
            status = "UNMANAGED"
        return {
            "status": "PENDING" if pending else status,
            "desired": wanted, "observed": version,
            "operation_id": pending.get("operation_id") if pending else None,
        }
