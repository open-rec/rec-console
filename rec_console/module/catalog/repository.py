"""Index snapshots when their authoritative source is successfully read."""

from rec_console.infrastructure.database import metadata, records
from rec_console.infrastructure.database.connection import query
from rec_console.module.catalog.workflows import CATALOG, WORKFLOWS


def workflows():
    if not metadata.url():
        return
    with metadata.atomic() as db:
        for name, item in WORKFLOWS.items():
            records.register(db, "workflow", name, CATALOG["version"],
                             "airflow", item)
            for key, label in item.get("algorithms", {}).items():
                records.register(db, "algorithm", name + "/" + key,
                                 CATALOG["version"], "airflow",
                                 dict(id=key, label=label, workflow=name))


def features(catalog):
    if not metadata.url() or "catalog_version" not in catalog:
        return
    version = catalog["catalog_version"]
    with metadata.atomic() as db:
        records.register(db, "feature", "ranking", version, "rec-algorithm",
                         catalog)
        for key, definition in catalog.get("models", {}).items():
            records.register(db, "algorithm", "ranking/" + key, version,
                             "rec-algorithm", definition)


def models(target, manifests):
    if not metadata.url():
        return
    with metadata.atomic() as db:
        for item in manifests:
            version = records.identity("model", item)
            records.register(db, "model", target, version,
                             "manifest", item, item.get("created_at"))


def versions(kind, resource, limit):
    if not metadata.url():
        return []
    with metadata.connection() as db:
        rows = query(db, """
            SELECT resource,version,digest,source,registered_at
            FROM console_catalog WHERE kind=?
            AND (resource=? OR ?='') ORDER BY registered_at DESC LIMIT ?
        """, (kind, resource, resource, limit))
        return [dict(resource=r[0], version=r[1], digest=r[2],
                     source=r[3], registered_at=r[4]) for r in rows]
