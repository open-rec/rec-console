"""Offline features and training capability transport."""

from rec_console.config.settings import setting
from rec_console.infrastructure.client.http import (
    Timeout,
    UpstreamError,
    request_json,
)


class CapabilityClient:
    def _request(self, base, path, payload=None):
        try:
            result = request_json(
                base.rstrip("/") + path,
                method="POST" if payload is not None else "GET",
                service="rec-algorithm",
                payload=payload, timeout=Timeout.MODEL_METADATA,
            )
        except UpstreamError as error:
            if error.status == 422:
                raise ValueError(str(error)) from error
            raise
        if result.get("code") != 0 or "data" not in result:
            raise UpstreamError(result.get("message") or "rank request failed")
        return result["data"]

    def algorithm_request(self, path, payload=None):
        base = setting("REC_ALGORITHM_URL")
        return self._request(base, path, payload)
