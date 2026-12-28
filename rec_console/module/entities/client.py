"""Read-only user, item and event queries through rec-server."""

import os
from urllib.parse import quote

from rec_console.infrastructure.http import (
    Timeout,
    UpstreamError,
    request_json,
)


class EntityQueryError(UpstreamError):
    pass


class EntityQueryClient:
    def __init__(self, base_url=None, timeout=Timeout.REC_SERVER):
        self.base_url = (base_url or os.environ.get(
            "REC_SERVER_URL", "http://rec-server:13579")).rstrip("/")
        self.timeout = timeout

    def user(self, user_id):
        return self._get("/api/query/user/%s" % quote(user_id, safe=""))

    def item(self, item_id):
        return self._get("/api/query/item/%s" % quote(item_id, safe=""))

    def events(self, user_id, scene, event_type):
        return self._get(
            "/api/query/event/%s/%s/%s" %
            (quote(
                user_id, safe=""), quote(
                scene, safe=""), quote(
                event_type, safe="")))

    def _get(self, path):
        result = request_json(
            self.base_url + path, service="rec-server query",
            timeout=self.timeout, error_type=EntityQueryError,
        )
        if not result.get("status"):
            raise EntityQueryError(result.get(
                "msg") or "invalid rec-server query response")
        return result.get("data")
