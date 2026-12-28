"""Training orchestration over registered rank capabilities and Airflow."""

import os

from rec_console.infrastructure.airflow_client import AirflowClient
from rec_console.infrastructure.http import (
    Timeout,
    UpstreamError,
    request_json,
)


class ModelTraining:
    def _request(self, base, path, payload=None):
        health = path == "/health"
        try:
            result = request_json(
                base.rstrip("/") + path,
                method="POST" if payload is not None else "GET",
                service="rank-engine" if health else "rec-algorithm",
                payload=payload, timeout=Timeout.MODEL_METADATA,
            )
        except UpstreamError as error:
            if (health and error.status == 503
                    and error.payload.get("data") is not None):
                return error.payload["data"]
            if error.status == 422:
                raise ValueError(str(error)) from error
            raise
        if result.get("code") != 0 or "data" not in result:
            raise UpstreamError(result.get("message") or "rank request failed")
        return result["data"]

    def algorithm_request(self, path, payload=None):
        base = os.environ.get(
            "REC_ALGORITHM_URL", "http://rec-algorithm-runner:8090"
        )
        return self._request(base, path, payload)

    def catalog(self):
        return self.algorithm_request("/features")

    def runtime(self):
        base = os.environ.get("RANK_ENGINE_URL", "http://rank-engine:8123")
        return self._request(base, "/health")

    def submit(self, configuration):
        configuration = dict(configuration)
        configuration["feature_selection"] = self.algorithm_request(
            "/features/validate", configuration
        )
        # This DAG only produces evaluated artifacts. Publication is separate.
        airflow = AirflowClient()
        airflow.update_dag("openrec_rank_model", paused=False)
        return airflow.trigger("openrec_rank_model", configuration)

    def runs(self):
        return AirflowClient().runs("openrec_rank_model", 30)
