"""Versioned rank-model activation and rollback control."""

import json
from datetime import datetime, timezone
from pathlib import Path

from rec_console.config import data_directory
from rec_console.config.settings import setting
from rec_console.infrastructure.client.rank_engine import (
    ActivationRejected,
    RankEngineClient,
)
from rec_console.infrastructure.files import write_json
from rec_console.infrastructure.lock.release import release_lock
from rec_console.module.catalog import repository as catalog
from rec_console.module.model.artifacts import ModelArtifacts
from rec_console.module.model.repository import ModelHistory
from rec_console.module.runtime.repository import PendingConflict


def _identity(release):
    return release["scene"], release["version"]


class ModelReleaseStore:
    def __init__(self, artifact_root=None, data_root=None, rank_url=None):
        self.artifact_root = Path(
            artifact_root
            or setting("MODEL_ARTIFACT_ROOT")
        )
        self.data_root = data_directory(data_root) / "models"
        self.rank_url = (
            rank_url
            or setting("RANK_ENGINE_URL")
        ).rstrip("/")

        self.artifacts = ModelArtifacts(self.artifact_root)
        self.client = RankEngineClient(self.rank_url)

    def _repo(self, target):
        return ModelHistory(self.data_root, target)

    def _load(self, scene, manifest):
        return self.client.activate(scene, manifest)

    def _runtime(self, target):
        return self.client.current(target)

    _write = staticmethod(write_json)

    def list(self, scene, target_type="item"):
        self.artifacts.validate_scope(scene, target_type)
        with release_lock(self.data_root / target_type / "release.lock"):
            pending = self._reconcile(target_type)
            return self._listing(scene, target_type, pending)

    def _listing(self, scene, target_type, pending=None):
        releases = self.artifacts.list(scene, target_type)
        catalog.models(target_type, releases)
        current = self._repo(target_type).current()
        if pending:
            current = None
        previous = None
        if current:
            retained = {
                _identity(item): item for item in releases
                if item.get("gate", {}).get("passed")
            }
            for entry in self._repo(target_type).activations():
                if not entry or entry.get("status") != "active":
                    continue
                key = _identity(entry)
                if key != _identity(current) and key in retained:
                    previous = retained[key]
                    break
        return {
            "pending": pending,
            "rollback_target": previous,
            "scene": scene,
            "active_version": current.get("version") if current else None,
            "target_type": target_type,
            "active": current,
            "releases": releases,
        }

    def publish(self, scene, version, target_type="item"):
        self.artifacts.validate_scope(scene, target_type)
        with release_lock(self.data_root / target_type / "release.lock"):
            intent = self._repo(target_type).pending()
            pending = self._reconcile(target_type)
            if intent and not pending and (scene, version) == _identity(
                    intent):
                listing = self._listing(scene, target_type)
                return dict(listing, activated=listing["active"])
            if pending:
                raise PendingConflict("activation needs reconciliation")
            return self._publish(scene, version, target_type)

    def _publish(self, scene, version, target_type,
                 operation="publish"):
        manifest = self.artifacts.manifest(scene, version, target_type)
        if not manifest.get("gate", {}).get("passed"):
            raise ValueError("model did not pass its evaluation gate")
        repo = self._repo(target_type)
        intent = dict(
            manifest, status="pending", target_type=target_type,
            operation=operation,
            activated_at=datetime.now(timezone.utc).isoformat(),
        )
        catalog.models(target_type, [
            {k: v for k, v in manifest.items() if k != "digests"}])
        intent = repo.begin(operation, intent)
        try:
            acknowledgement = self._load(scene, manifest)
        except ActivationRejected:
            repo.reject(intent)
            raise
        if acknowledgement and "runtime_revision" in acknowledgement:
            intent["runtime_revision"] = acknowledgement["runtime_revision"]
            repo.update(intent)
        if self._reconcile(target_type):
            raise PendingConflict("activation pending runtime confirmation")
        listing = self._listing(scene, target_type)
        return dict(listing, activated=listing["active"])

    @staticmethod
    def _confirmed(intent, runtime):
        expected = "/models/releases/%s/%s/%s/%s" % (
            intent["target_type"], intent["scene"],
            intent["version"], intent["model"],
        )
        if (not runtime or runtime.get("path") != expected
                or runtime.get("target_type") != intent["target_type"]):
            return False
        revision = runtime.get("runtime_revision")
        if revision != intent.get("runtime_revision", revision):
            return False
        # File-only rankers can lack digests. Shared runtimes must
        # confirm both artifacts and a published revision.
        actual = runtime.get("digests")
        if revision is not None and (
            type(revision) is not int or revision < 1 or not actual
        ):
            return False
        return actual is None or actual == intent.get("digests", actual)

    def _reconcile(self, target_type):
        """Retry an interrupted commit under the target lock."""
        root = self.data_root / target_type
        repo = self._repo(target_type)
        intent = repo.pending()
        if not intent:
            return None
        try:
            runtime = self._runtime(target_type)
            if not self._confirmed(intent, runtime):
                return intent
            revision = runtime.get("runtime_revision")
            current = repo.current()
            if (current and revision is not None
                    and _identity(current) == _identity(intent)
                    and current.get("runtime_revision") == revision
                    and current.get("digests") == intent.get("digests")):
                repo.accept(current, intent)
                return None
            release = dict(intent, status="active", runtime=runtime)
            if revision is not None:
                release["runtime_revision"] = revision
            if repo.sql:
                repo.accept(release, intent)
            else:
                filename = release["activated_at"].replace(":", "-") + ".json"
                self._write(root / "history" / filename, release)
                self._write(root / "current.json", release)
                (root / "pending.json").unlink(missing_ok=True)
        except (OSError, RuntimeError, json.JSONDecodeError):
            return intent
        return None

    def rollback(self, scene, version=None, target_type="item"):
        self.artifacts.validate_scope(scene, target_type)
        with release_lock(self.data_root / target_type / "release.lock"):
            return self._rollback(scene, version, target_type)

    def _rollback(self, scene, version=None, target_type="item"):
        intent = self._repo(target_type).pending()
        if self._reconcile(target_type):
            raise PendingConflict("activation needs reconciliation")
        listing = self._listing(scene, target_type)
        if (intent and intent.get("operation") == "rollback"
                and (not version or version == intent["version"])
                and scene in ("global", intent["scene"])):
            return dict(listing, activated=listing["active"])
        previous = listing["rollback_target"]
        candidates = [previous] if previous else []
        if version:
            candidates = [
                item
                for item in listing["releases"]
                if item.get("version") == version
            ]
            if len(candidates) > 1:
                raise ValueError(
                    "ambiguous version; specify its training scene"
                )
        if not candidates:
            raise ValueError(
                "no retained model version is available for rollback"
            )
        selected = candidates[0]
        return self._publish(
            selected["scene"], selected["version"], target_type,
            operation="rollback",
        )
