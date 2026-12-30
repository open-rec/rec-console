"""Read models for recent actions and individual server synchronization."""

from concurrent.futures import ThreadPoolExecutor

from rec_console.config.settings import setting
from rec_console.infrastructure.client.rec_server import (
    RecServerClient,
    RecServerError,
)
from rec_console.infrastructure.database import metadata
from rec_console.infrastructure.database.connection import query


def publications(kind, resource, limit):
    if not metadata.url():
        return dict(managed=False, history=[])
    with metadata.connection() as db:
        rows = query(db, """
            SELECT id,action,actor,reason,version,previous_version,status,
                   started_at,finished_at
            FROM console_operations WHERE kind=? AND resource=?
            ORDER BY started_at DESC, id DESC LIMIT ?
        """, (kind, resource, limit))
        history = [dict(id=r[0], action=r[1], actor=r[2], reason=r[3],
                        version=r[4], previous_version=r[5], status=r[6],
                        started_at=r[7], finished_at=r[8]) for r in rows]
        row = query(db, """
            SELECT version,digest,confirmed_at,observed_version,
                   observed_digest,observed_at FROM console_runtime
            WHERE kind=? AND resource=?
        """, (kind, resource)).fetchone()
        pending = query(db, """
            SELECT id,version FROM console_operations
            WHERE kind=? AND resource=? AND status='PENDING'
        """, (kind, resource)).fetchone()
    current = dict(version=row[0], digest=row[1], confirmed_at=row[2],
                   observed_version=row[3], observed_digest=row[4],
                   observed_at=row[5]) if row else None
    return dict(managed=True, history=history, current=current,
                pending=dict(id=pending[0], version=pending[1])
                if pending else None)


def _probe(url):
    client = RecServerClient(url, timeout=2)
    try:
        status = client._request("GET", "/internal/serving-graph/sync")
    except RecServerError:
        return dict(available=False)
    return dict(available=True, **{key: status.get(key) for key in (
        "current", "desired", "managed", "lastSync",
        "synchronized", "usingDefaults")})


def synchronization():
    peers = sorted({p.strip().rstrip("/") for p in
                    setting("OPENREC_FACT_REPLICAS").split(",")} - {""})
    with ThreadPoolExecutor(max_workers=8) as pool:
        results = list(pool.map(_probe, peers or [None]))
    return dict(individual=bool(peers), replicas=results)
