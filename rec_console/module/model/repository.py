"""A target's activation order is independent of model training times."""

import json

from rec_console.infrastructure.database import metadata
from rec_console.infrastructure.database.connection import query
from rec_console.module.runtime.repository import Releases


class ModelHistory(Releases):
    def __init__(self, root, target):
        super().__init__("model", target, root / target)

    def _register(self, db, version, item, intent):
        # The manifest is already in the catalog before activation starts.
        # Loading a model again does not create a new artifact version.
        pass

    def activations(self):
        if not self.sql:
            return self.history(limit=None)
        with metadata.connection() as db:
            rows = query(db, """
                SELECT payload FROM console_operations
                WHERE kind=? AND resource=? AND status='CONFIRMED'
                AND action IN ('publish','rollback','import','observe')
                ORDER BY started_at DESC
            """, self.scope)
            return [json.loads(r[0]) for r in rows]
