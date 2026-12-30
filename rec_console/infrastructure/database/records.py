"""Portable SQL primitives shared by migration and online repositories."""

import hashlib
import json
from datetime import datetime, timezone
from uuid import uuid4

from rec_console.infrastructure.database.connection import query


def now():
    return datetime.now(timezone.utc).isoformat()


def encode(value, *, canonical=False):
    # Preserve nested map order for rec-server's graph checksum on rollback.
    return json.dumps(value, ensure_ascii=False, sort_keys=canonical,
                      allow_nan=False, separators=(",", ":"))


def digest(value):
    return hashlib.sha256(encode(value, canonical=True).encode()).hexdigest()


def identity(kind, item):
    version = str(item["version"])
    if kind == "model":
        return item["scene"] + "/" + version
    return version


def checksum(item):
    return (item.get("checksum") or item.get("model_sha256")
            or (item.get("digests") or {}).get("model")
            or digest(item.get("config", item.get("graph", item))))


def register(db, kind, resource, version, source, value, stamp=None):
    query(db, """
        INSERT INTO console_catalog
          (kind,resource,version,digest,source,registered_at,definition)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING
    """, (kind, resource, str(version), digest(value), source,
          stamp or now(), encode(value)))


def operation(db, kind, resource, action, value, *, status="PENDING",
              actor="console", reason="", stamp=None, key=None):
    stamp = stamp or now()
    key = key or uuid4().hex
    query(db, """
        INSERT INTO console_operations
          (id,kind,resource,action,actor,reason,version,previous_version,
           status,started_at,finished_at,payload)
        VALUES (?,?,?,?,?,?,?,(SELECT version FROM console_runtime
                WHERE kind=? AND resource=?),?,?,?,?)
        ON CONFLICT (id) DO NOTHING
    """, (key, kind, resource, action, actor, reason, identity(kind, value),
          kind, resource, status, stamp,
          None if status == "PENDING" else stamp, encode(value)))
    return key


def confirm(db, kind, resource, item, *, imported=False):
    stamp = (item.get("activated_at") or item.get("published_at")
             or now()) if imported else now()
    version = identity(kind, item)
    check = checksum(item)
    query(db, """
        INSERT INTO console_runtime
          (kind,resource,version,digest,confirmed_at,body,
           observed_version,observed_digest,observed_at)
        VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT(kind,resource) DO UPDATE SET
          version=excluded.version,digest=excluded.digest,
          confirmed_at=excluded.confirmed_at,body=excluded.body,
          observed_version=excluded.observed_version,
          observed_digest=excluded.observed_digest,
          observed_at=excluded.observed_at
    """, (kind, resource, version, check, stamp, encode(item),
          None if imported else version, None if imported else check,
          None if imported else stamp))


def experiment(db, ab_id, row):
    plan = row["plan"]
    query(db, """
        INSERT INTO console_experiments
          (ab_id,revision,version,state,scene,body) VALUES(?,?,?,?,?,?)
        ON CONFLICT (ab_id) DO UPDATE SET
          revision=excluded.revision,version=excluded.version,
          state=excluded.state,scene=excluded.scene,body=excluded.body
    """, (ab_id, plan["revision"], row["version"], row["state"],
          plan["scene"], encode(row)))


def report(db, ab_id, revision, name, body):
    query(db, """
        INSERT INTO console_reports
          (ab_id,revision,report_id,as_of,body) VALUES (?,?,?,?,?)
        ON CONFLICT(ab_id,revision,report_id) DO UPDATE SET
          as_of=excluded.as_of,body=excluded.body
        WHERE excluded.as_of >= console_reports.as_of
    """, (ab_id, int(revision), name, body["asOf"], encode(body)))


def experiment_versions(db, ab_id, row, *, imported=False):
    plan = row["plan"]
    revisions = [*row.get("history", {}).values(), row] if imported else [row]
    for snapshot in revisions:
        register(db, "experiment", ab_id, snapshot["plan"]["revision"],
                 "console", {k: snapshot.get(k) for k in
                             ("plan", "graphs", "definition")})
    audit = row.get("audit", [])
    for i in range(0 if imported else max(0, len(audit) - 1), len(audit)):
        event = audit[i]
        stamp = datetime.fromtimestamp(event["at"] / 1000,
                                       timezone.utc).isoformat()
        operation(db, "experiment", ab_id, event["action"],
                  dict(event, version=event["revision"]), status="CONFIRMED",
                  actor=event["actor"], reason=event["reason"], stamp=stamp,
                  key=f"ab:{ab_id}:{i}")
    confirm(db, "experiment", ab_id,
            dict(version=plan["revision"], state=row["state"], plan=plan),
            imported=imported)
