"""Rank inference service API and uncertain activation responses."""

from rec_console.infrastructure.client.http import (
    Timeout,
    UpstreamError,
    request_json,
)

PUBLICATION_UNKNOWN = 1008


class ActivationRejected(RuntimeError):
    """The runtime explicitly rejected a load before confirming activation."""


class RankEngineClient:
    def __init__(self, base_url):
        self.rank_url = base_url

    def health(self):
        try:
            result = request_json(
                self.rank_url + "/health", service="rank-engine",
                timeout=Timeout.MODEL_METADATA,
            )
        except UpstreamError as error:
            if error.status == 503 and error.payload.get("data") is not None:
                return error.payload["data"]
            raise
        if result.get("code") != 0 or "data" not in result:
            raise UpstreamError(result.get("message") or "rank health failed")
        return result["data"]

    def current(self, target_type):
        url = self.rank_url + "/model/current/" + target_type
        result = request_json(url, service="rank-engine",
                              timeout=Timeout.MODEL_CURRENT)
        if result.get("status") != "success":
            raise RuntimeError("runtime lookup failed")
        return result.get("data")

    def activate(self, scene, manifest):
        version = manifest["version"]
        target = manifest.get("target_type", "item")
        root = f"/models/releases/{target}/{scene}/{version}"
        payload = {
            "type": manifest.get("model_type", "lr"),
            "target_type": target,
            "expected_digests": manifest["digests"],
            "model": f"{root}/{manifest['model']}",
            "feature": f"{root}/{manifest['feature']}",
        }
        if payload["type"] == "fm":
            payload["factor_dim"] = manifest.get(
                "metrics", {}).get("factor_dim")
        result = request_json(
            self.rank_url + "/model/load", method="POST",
            service="rank-engine model activation",
            payload=payload, timeout=Timeout.MODEL_LOAD,
        )
        if (result.get("code") == PUBLICATION_UNKNOWN
                or result.get("status") not in ("success", "fail")):
            # An unreadable acknowledgement is not proof the load failed.
            raise RuntimeError("rank-engine activation needs reconciliation")
        if result["status"] == "fail":
            raise ActivationRejected(
                "rank-engine rejected model: %s" % result.get("message")
            )
        return result.get("data")
