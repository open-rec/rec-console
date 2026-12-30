"""Versioned structured configuration for OpenRec DAG templates."""

import json
import re
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path

from rec_console.config import data_directory
from rec_console.config.settings import setting
from rec_console.infrastructure.files import write_json
from rec_console.infrastructure.lock.release import release_lock
from rec_console.module.catalog.workflows import DEFAULTS, LIMITS, WORKFLOWS
from rec_console.module.runtime.repository import Releases

DEFAULT_DAILY_RECALL = DEFAULTS["openrec_daily_recall"]
DEFAULT_DAILY_USER_RECALL = DEFAULTS["openrec_daily_user_recall"]


class DagConfigStore:
    def __init__(
            self,
            data_dir=None,
            publish_dir=None,
            dag_id="openrec_daily_recall"):
        if dag_id not in DEFAULTS:
            raise ValueError("unsupported configurable DAG: %s" % dag_id)
        self.dag_id = dag_id
        self.default = DEFAULTS[dag_id]
        self.data_dir = data_directory(data_dir)
        self.publish_dir = Path(publish_dir or setting("DAG_CONFIG_DIR"))

        root = self.data_dir / dag_id
        self.repo = Releases("dag", dag_id, root)
        self.lock = root / "publish.lock"
        self.path = self.publish_dir / (dag_id + ".json")

    def _apply(self, intent):
        # A local file replace is idempotent. A crash after the replace can
        # finish the SQL transaction without triggering another Airflow run.
        release = {k: intent[k] for k in ("version", "config", "published_at")}
        if not self.path.exists() or self._published() != release["config"]:
            write_json(self.path, release["config"], public=True)
        self.repo.accept(release, intent)
        return dict(release, history=self.history())

    def _published(self):
        try:
            return json.loads(self.path.read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            return None

    def current(self):
        with release_lock(self.lock):
            if intent := self.repo.pending():
                return self._apply(intent)
            result = self.repo.current()
            if not result:
                return dict(version=None, config=deepcopy(self.default),
                            history=[])
            result["history"] = self.history()
            result["file_synced"] = result["config"] == self._published()
            return result

    def publish(self, config):
        validated = self.validate(config, self.dag_id)
        with release_lock(self.lock):
            if intent := self.repo.pending():
                return self._apply_pending(intent, "publish", validated)
            stamp = datetime.now(timezone.utc)
            value = dict(version=stamp.strftime("%Y%m%dT%H%M%S%fZ"),
                         published_at=stamp.isoformat(), config=validated)
            return self._apply(self.repo.begin("publish", value))

    def _apply_pending(self, intent, action, config=None, version=None):
        result = self._apply(intent)
        if (intent["operation"] != action
                or config is not None and result["config"] != config
                or version is not None and result["version"] != version):
            raise ValueError("previous release recovered, refresh and retry")
        return result

    def rollback(self, version=None):
        with release_lock(self.lock):
            if intent := self.repo.pending():
                return self._apply_pending(intent, "rollback", version=version)
            current = (self.repo.current() or {}).get("version")
            target = next((row for row in self.repo.history(version)
                           if version or row["version"] != current), None)
            if not target:
                raise ValueError("DAG config rollback target is not retained")
            return self._apply(self.repo.begin("rollback", target))

    def history(self):
        return self.repo.history()

    @staticmethod
    def validate(config, dag_id="openrec_daily_recall"):
        result = deepcopy(DEFAULTS[dag_id])
        result.update(config or {})
        cron = str(result["schedule"]).split()
        if len(cron) != 5 or any(
            not re.match(
                r"^[\d*/?,\-]+$",
                field) for field in cron):
            raise ValueError("schedule must be a five-field cron expression")
        allowed = WORKFLOWS[dag_id]["algorithms"]
        algorithms = result["algorithms"]
        if not algorithms or len(set(algorithms)) != len(algorithms) \
                or any(item not in allowed
                       for item in algorithms):
            raise ValueError(
                "algorithms must be a unique non-empty subset of %s" %
                ", ".join(
                    allowed))
        if not re.match(r"^r\d{3,}$", str(result["default_revision"])):
            raise ValueError("default_revision must look like r001")
        for field, (minimum, maximum) in LIMITS.items():
            value = result[field]
            if not isinstance(value, int) or not minimum <= value <= maximum:
                raise ValueError("%s must be between %d and %d" %
                                 (field, minimum, maximum))
        return result
