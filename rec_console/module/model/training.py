"""Training orchestration over registered rank capabilities and Airflow."""

from pathlib import PurePosixPath

from rec_console.config.settings import data_directory, setting
from rec_console.infrastructure.client.airflow import AirflowClient
from rec_console.infrastructure.client.rank_engine import RankEngineClient
from rec_console.infrastructure.client.rec_algorithm import CapabilityClient
from rec_console.module.catalog import repository as catalog
from rec_console.module.model.repository import ModelHistory


class ModelTraining:
    def __init__(self):
        self.client = CapabilityClient()

    def algorithm_request(self, path, payload=None):
        return self.client.algorithm_request(path, payload)

    def catalog(self):
        result = self.algorithm_request("/features")
        catalog.features(result)
        return result

    def runtime(self):
        base = setting("RANK_ENGINE_URL")
        status = RankEngineClient(base.rstrip("/")).health()
        for target, name in (("item", "model"), ("user", "user_model")):
            info = status.get(name) or {}
            path = PurePosixPath(info.get("path") or "")
            prefix = PurePosixPath("/models/releases") / target
            version = None
            if (path.is_relative_to(prefix)
                    and len(path.relative_to(prefix).parts) == 3):
                version = str(path.relative_to(prefix).parent)
            repo = ModelHistory(data_directory() / "models", target)
            repo.observe(version, (info.get("digests") or {}).get("model"))
        return status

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
