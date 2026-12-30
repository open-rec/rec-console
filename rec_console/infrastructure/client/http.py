"""Transport shared by console clients. Never retry a write implicitly."""

import json
import urllib.error
import urllib.request
from dataclasses import dataclass
from email.message import Message
from http.client import HTTPException as ProtocolError


class Timeout:
    """Socket timeouts in seconds, grouped by upstream operation."""

    REC_SERVER = 5
    AIRFLOW_AUTH = 10
    AIRFLOW_API = 15
    MODEL_METADATA = 15
    MODEL_CURRENT = 10
    MODEL_LOAD = 60
    GRAFANA = 30
    SPARK_ANALYTICS = 7200


class UpstreamError(RuntimeError):
    def __init__(self, message, *, status=None, payload=None, timed_out=False):
        super().__init__(message)
        self.status = status
        self.payload = payload or {}
        self.timed_out = timed_out


@dataclass(frozen=True)
class HttpResponse:
    status: int
    body: bytes
    headers: Message | None


def fetch(request, *, service, timeout, error_type=UpstreamError):
    """Read responses and HTTP errors under the same timeout policy."""
    try:
        try:
            response = urllib.request.urlopen(request, timeout=timeout)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            return HttpResponse(
                getattr(response, "status", 200),
                response.read(),
                getattr(response, "headers", None),
            )
    except (OSError, ProtocolError) as error:
        if isinstance(getattr(error, "reason", error), TimeoutError):
            raise error_type(
                f"{service} timed out", timed_out=True
            ) from error
        raise error_type(f"{service} is unavailable") from error


def _detail(payload):
    # Return a short reason, never the entire error page or validation input.
    for key in ("detail", "message", "msg", "error"):
        value = payload.get(key)
        if isinstance(value, str) and value:
            return value[:512]
        if isinstance(value, list):
            return ", ".join(
                item["msg"] for item in value
                if isinstance(item, dict) and isinstance(item.get("msg"), str)
            )[:512]
    return ""


def request_json(url, *, service, timeout, method="GET", payload=None,
                 headers=None, error_type=UpstreamError, allow_empty=False,
                 require_object=True, sensitive=False):
    """Send JSON once. Each client interprets its own envelope."""
    data = None
    fields = {"Accept": "application/json", **(headers or {})}
    if payload is not None:
        fields["Content-Type"] = "application/json"
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    response = fetch(
        urllib.request.Request(url, data=data, method=method, headers=fields),
        service=service, timeout=timeout, error_type=error_type,
    )
    try:
        result = json.loads(response.body) if response.body else None
    except ValueError as error:
        if response.status < 400:
            raise error_type(f"{service} returned invalid JSON") from error
        result = None
    if response.status >= 400:
        info = result if isinstance(result, dict) and not sensitive else {}
        reason = _detail(info)
        message = f"{service} returned HTTP {response.status}"
        raise error_type(
            f"{message}: {reason}" if reason else message,
            status=response.status, payload=info,
            timed_out=response.status in (408, 504),
        )
    if not response.body and allow_empty:
        return {}
    if result is None or (require_object and not isinstance(result, dict)):
        raise error_type(f"{service} returned an invalid response")
    return result
