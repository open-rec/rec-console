"""rec-server control API."""
from urllib.parse import quote, urlencode

from rec_console.config.settings import setting
from rec_console.infrastructure.client.http import (
    Timeout,
    UpstreamError,
    request_json,
)


class RecServerError(UpstreamError):
    """Raised when rec-server rejects or cannot serve a graph request."""


class RecServerClient:
    def __init__(self, base_url=None, token=None, timeout=Timeout.REC_SERVER,
                 target="item"):
        self.target = target
        self.base_url = (base_url or setting("REC_SERVER_URL")).rstrip("/")
        self.token = token or setting("SERVING_GRAPH_TOKEN")
        self.timeout = timeout

    def current(self, experiment=None):
        params = {"experiment": experiment} if experiment else {}
        if self.target != "item":
            params["target"] = self.target
        suffix = "?" + urlencode(params) if params else ""
        return self._request("GET", "/internal/serving-graph" + suffix)

    def preview_recall(self, channel, scene, size):
        query = urlencode({"scene": scene, "size": size})
        path = f"/internal/serving-graph/recall/{channel}?{query}"
        return self._request("GET", path)

    def components(self):
        return self._request(
            "GET", "/internal/serving-graph/components?" +
            urlencode({"target": self.target}))

    def check_graph(self, graph):
        return self._request(
            "POST", "/internal/serving-graph/validate?" +
            urlencode({"target": self.target}), graph)

    def activate(self, graph, version, experiment="default", expected=None):
        return self._request("PUT", "/internal/serving-graph", graph,
                             version, experiment, expected)

    def configure_routing(self, routing):
        return self._request("PUT", "/internal/serving-graph/routing", routing)

    def create_experiment(self, name):
        return self._request("POST",
                             "/internal/serving-graph/experiments",
                             {"name": name})

    def set_experiment_enabled(self, name, enabled):
        path = "/internal/serving-graph/experiments/%s/enabled" % quote(
            name, safe="")
        return self._request("PUT", path, {"enabled": enabled})

    def delete_experiment(self, name):
        path = "/internal/serving-graph/experiments/%s" % quote(name, safe="")
        return self._request("DELETE", path)

    def _request(self, method, path, body=None, version=None, experiment=None,
                 expected=None):
        headers = {"Accept": "application/json", "X-OpenRec-Token": self.token}
        if version:
            headers["X-Graph-Version"] = version
        if experiment:
            headers["X-Ab-Experiment"] = experiment
        if expected:
            headers["X-Expected-Checksum"] = expected
        if method == "PUT" and path == "/internal/serving-graph":
            headers["X-Graph-Target"] = self.target
        prepare = method == "PUT" and path.endswith(
            ("/plans", "/routing", "/internal/serving-graph"))
        result = request_json(
            self.base_url + path, service="rec-server serving graph",
            method=method, payload=body, headers=headers,
            timeout=max(60, self.timeout) if prepare else self.timeout,
            error_type=RecServerError,
        )
        if "status" in result:
            if not result.get("status"):
                raise RecServerError(result.get(
                    "msg") or "rec-server rejected serving graph",
                    status=400, payload=result)
            return result.get("data")
        return result
