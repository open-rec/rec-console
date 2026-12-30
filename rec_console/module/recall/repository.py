"""Retain release metadata even when ES has removed a physical index."""

from rec_console.infrastructure.database import metadata, records
from rec_console.module.runtime.repository import PendingConflict, Releases


class AliasHistory(Releases):
    def __init__(self, root, alias):
        super().__init__("recall", alias, root / "recall" / alias)

    def _register(self, db, version, item, intent):
        metadata = item.get("metadata", {})
        definition = dict(
            index=version,
            expected_documents=metadata.get("expected_documents"))
        records.register(db, *self.scope, version, "elasticsearch",
                         definition, metadata.get("activated_at"))

    def reconcile(self, active):
        intent = self.pending()
        if intent and active == [intent["version"]]:
            item = {k: v for k, v in intent.items()
                    if k not in ("operation", "operation_id")}
            self.accept(item, intent)
        elif intent:
            raise PendingConflict("索引切换结果待确认，请先核对在线别名")
        return intent

    def inspect(self, active, releases):
        if not self.sql:
            return
        with metadata.atomic() as db:
            for row in releases:
                if row["published"]:
                    self._register(db, row["index"], {"metadata": row}, None)
        if len(active) == 1 and not self.current() and not self.pending():
            row = next((r for r in releases if r["index"] == active[0]), {})
            self.accept(dict(version=active[0], alias=self.resource,
                             metadata=row))
        version = active[0] if len(active) == 1 else None
        self.observe(version, None)
