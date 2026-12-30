"""Transport contracts for the upstream services, without live credentials."""

import io
import json
from email.message import Message
from http.client import IncompleteRead
from unittest.mock import patch
from urllib.error import HTTPError, URLError

import pytest

from rec_console.infrastructure.client.airflow import AirflowClient, AirflowError
from rec_console.infrastructure.client.http import UpstreamError, request_json
from rec_console.infrastructure.client.analytics import AnalyticsClient
from rec_console.module.model.training import ModelTraining
from rec_console.module.monitor.router import _fetch_grafana
from rec_console.module.runtime.service import RecServerClient


def http_error(code, payload):
    headers = Message()
    headers["Content-Type"] = "application/json"
    headers["Set-Cookie"] = "private"
    return HTTPError("http://test", code, "test", headers, io.BytesIO(json.dumps(payload).encode()))


@pytest.mark.parametrize("reason", [
    TimeoutError(), URLError(TimeoutError()), http_error(504, {}), http_error(408, {}),
])
def test_timeout_does_not_retry_mutation(reason):
    with patch("urllib.request.urlopen", side_effect=reason) as send:
        with pytest.raises(UpstreamError) as failure:
            RecServerClient(token="fixture").activate({"nodes": []}, "v1", "blue")
    assert failure.value.timed_out
    send.assert_called_once()
    request = send.call_args.args[0]
    assert request.get_method() == "PUT"
    assert request.headers["X-graph-target"] == "item"
    assert send.call_args.kwargs == {"timeout": 60}
    assert request.headers["X-graph-version"] == "v1"
    assert request.headers["X-ab-experiment"] == "blue"
    assert request.headers["X-openrec-token"] == "fixture"
    assert json.loads(request.data) == {"nodes": []}


@pytest.mark.parametrize("raw", [b"not JSON", b"", b"null", b"[]", b"42", b"\xff"])
def test_invalid_success_response_is_not_a_client_validation_error(raw):
    with patch("urllib.request.urlopen", return_value=io.BytesIO(raw)):
        with pytest.raises(UpstreamError, match="invalid"):
            request_json("http://test", service="test", timeout=2)


def test_body_read_error_is_wrapped_and_closed():
    response = io.BytesIO()
    with patch.object(response, "read", side_effect=IncompleteRead(b"partial")), \
            patch("urllib.request.urlopen", return_value=response):
        with pytest.raises(UpstreamError, match="unavailable"):
            ModelTraining().catalog()
    assert response.closed


def test_auth_failure_never_echoes_upstream_response():
    with patch("urllib.request.urlopen", side_effect=http_error(401, {"detail": "secret"})) as send:
        with pytest.raises(AirflowError, match="401") as failure:
            AirflowClient(password="secret").dags()
    assert "secret" not in str(failure.value) and not failure.value.payload
    assert send.call_count == 1 and send.call_args.kwargs == {"timeout": 10}


def test_airflow_allows_empty_actions_and_text_logs():
    replies = [io.BytesIO(b'{"access_token":"token"}'), io.BytesIO(),
               io.BytesIO(b'{"access_token":"token"}'), io.BytesIO(b'"text"')]
    with patch("urllib.request.urlopen", side_effect=replies) as send:
        client = AirflowClient(password="secret")
        assert client.update_dag("example", True) == {}
        assert client.logs("dag", "run", "task") == "text"
    assert [call.kwargs["timeout"] for call in send.call_args_list] == [10, 15, 10, 15]


def test_rank_unhealthy_runtime_is_visible_and_validation_remains_a_user_error():
    replies = [http_error(503, {"data": {"ready": False}}),
               http_error(422, {"detail": [{"msg": "invalid feature", "input": "private"}]})]
    with patch("urllib.request.urlopen", side_effect=replies):
        assert ModelTraining().runtime() == {"ready": False}
        with pytest.raises(ValueError, match="invalid feature") as failure:
            ModelTraining().submit({})
        assert "private" not in str(failure.value)


def test_proxy_forwards_grafana_status_and_content_only():
    with patch("urllib.request.urlopen", side_effect=http_error(403, {"detail": "denied"})):
        result = _fetch_grafana("http://grafana/")
    assert result.status_code == 403
    assert json.loads(result.body) == {"detail": "denied"}
    assert "set-cookie" not in result.headers


def test_analytics_uses_long_timeout_and_separate_cache_per_runner():
    AnalyticsClient._cache.clear()
    replies = [io.BytesIO(json.dumps({"status": "success", "analytics": {"rows": i}}).encode())
               for i in (1, 2)]
    with patch("urllib.request.urlopen", side_effect=replies) as send:
        for i in (1, 2):
            client = AnalyticsClient(f"http://runner-{i}")
            assert client.query("2026-01-01", "2026-01-02", refresh=(i == 1))["rows"] == i
    assert [call.kwargs["timeout"] for call in send.call_args_list] == [7200, 7200]


def test_complete_graph_publication_preserves_target_and_stale_write_check():
    with patch("urllib.request.urlopen", side_effect=http_error(400, {"msg": "rejected"})) as send:
        client = RecServerClient(target="user", token="fixture")
        with pytest.raises(UpstreamError, match="rejected"):
            client.activate({"nodes": [], "edges": []}, "v2", expected="old")
    request = send.call_args.args[0]
    assert request.get_method() == "PUT"
    assert request.headers["X-graph-target"] == "user"
    assert request.headers["X-expected-checksum"] == "old"
