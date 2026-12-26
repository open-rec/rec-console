"""Versioned rank-model activation and rollback control."""

import hashlib
import json
import os
import re
import tempfile
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

from rec_console.config import data_directory
from rec_console.infrastructure.release_lock import release_lock


class ActivationRejected(RuntimeError):
    """The runtime explicitly rejected a load before confirming activation."""


def _identity(release):
    return release["scene"], release["version"]


class ModelReleaseStore:
    def __init__(self, artifact_root=None, data_root=None, rank_url=None):
        self.artifact_root = Path(
            artifact_root
            or os.environ.get("MODEL_ARTIFACT_ROOT", "/models/releases")
        )
        self.data_root = data_directory(data_root) / "models"
        self.rank_url = (
            rank_url
            or os.environ.get("RANK_ENGINE_URL", "http://rank-engine:8123")
        ).rstrip("/")

    def list(self, scene, target_type="item"):
        self._validate_scope(scene, target_type)
        with release_lock(self.data_root / target_type / "release.lock"):
            pending = self._reconcile(target_type)
            return self._listing(scene, target_type, pending)

    def _listing(self, scene, target_type, pending=None):
        releases = []
        scene_root = self.artifact_root / target_type / scene
        paths = (
            (self.artifact_root / target_type).glob("*/*/manifest.json")
            if scene == "global"
            else scene_root.glob("*/manifest.json")
        )
        for path in sorted(paths, reverse=True):
            try:
                releases.append(json.loads(path.read_text()))
            except (OSError, json.JSONDecodeError):
                continue
        releases.sort(
            key=lambda item: item.get("created_at", item["version"]),
            reverse=True,
        )
        current = self._read(self.data_root / target_type / "current.json")
        if pending:
            current = None
        previous = None
        if current:
            retained = {
                _identity(item): item for item in releases
                if item.get("gate", {}).get("passed")
            }
            history = self.data_root / target_type / "history"
            for path in sorted(history.glob("*.json"), reverse=True):
                entry = self._read(path)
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
        self._validate_scope(scene, target_type)
        with release_lock(self.data_root / target_type / "release.lock"):
            intent = self._read(self.data_root / target_type / "pending.json")
            pending = self._reconcile(target_type)
            if intent and not pending and (scene, version) == _identity(
                    intent):
                listing = self._listing(scene, target_type)
                return dict(listing, activated=listing["active"])
            if pending and _identity(pending) != (scene, version):
                raise RuntimeError("another activation needs reconciliation")
            return self._publish(scene, version, target_type, pending)

    def _publish(self, scene, version, target_type, pending=None,
                 operation="publish"):
        manifest = self._manifest(scene, version, target_type)
        if not manifest.get("gate", {}).get("passed"):
            raise ValueError("model did not pass its evaluation gate")
        path = self.data_root / target_type / "pending.json"
        intent = pending or dict(
            manifest, status="pending", target_type=target_type,
            operation=operation,
            activated_at=datetime.now(timezone.utc).isoformat(),
        )
        if not pending:
            self._write(path, intent)
        try:
            self._load(scene, manifest)
        except ActivationRejected:
            if not pending:
                path.unlink()
            raise
        if self._reconcile(target_type):
            raise RuntimeError("activation pending runtime confirmation")
        listing = self._listing(scene, target_type)
        return dict(listing, activated=listing["active"])

    def _runtime(self, target_type):
        url = self.rank_url + "/model/current/" + target_type
        with urllib.request.urlopen(url, timeout=10) as response:
            result = json.loads(response.read())
        if result.get("status") != "success":
            raise RuntimeError("runtime lookup failed")
        return result.get("data")

    def _reconcile(self, target_type):
        """Retry an interrupted commit under the target lock."""
        root = self.data_root / target_type
        path = root / "pending.json"
        intent = self._read(path)
        if not intent:
            return None
        try:
            runtime = self._runtime(target_type)
            expected = "/models/releases/%s/%s/%s/%s" % (
                target_type, intent["scene"],
                intent["version"], intent["model"],
            )
            if (
                not runtime
                or runtime.get("target_type") != target_type
                or runtime.get("path") != expected
            ):
                return intent
            release = dict(intent, status="active", runtime=runtime)
            filename = release["activated_at"].replace(":", "-") + ".json"
            self._write(root / "history" / filename, release)
            self._write(root / "current.json", release)
            path.unlink()
        except (OSError, RuntimeError, json.JSONDecodeError):
            return intent
        return None

    def rollback(self, scene, version=None, target_type="item"):
        self._validate_scope(scene, target_type)
        with release_lock(self.data_root / target_type / "release.lock"):
            return self._rollback(scene, version, target_type)

    def _rollback(self, scene, version=None, target_type="item"):
        intent = self._read(self.data_root / target_type / "pending.json")
        if self._reconcile(target_type):
            raise RuntimeError("activation needs reconciliation")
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

    def _manifest(self, scene, version, target_type="item"):
        self._validate_scope(scene, target_type)
        if not re.fullmatch(r"[A-Za-z0-9_-]+", version):
            raise ValueError("invalid version")
        manifest = self._read(
            self.artifact_root
            / target_type
            / scene
            / version
            / "manifest.json"
        )
        if (
            not manifest
            or manifest.get("scene") != scene
            or manifest.get("version") != version
        ):
            raise ValueError("model version is not retained: %s" % version)
        for name in (manifest.get("model"), manifest.get("feature")):
            if (
                not name
                or Path(name).name != name
                or not (
                    self.artifact_root / target_type / scene / version / name
                ).is_file()
            ):
                raise ValueError("model artifact is incomplete: %s" % version)
        feature_path = (
            self.artifact_root
            / target_type
            / scene
            / version
            / manifest["feature"]
        )
        model_path = (
            self.artifact_root
            / target_type
            / scene
            / version
            / manifest["model"]
        )
        if (
            manifest.get("model_sha256")
            and hashlib.sha256(model_path.read_bytes()).hexdigest()
            != manifest["model_sha256"]
        ):
            raise ValueError("model checkpoint checksum does not match")
        expected_hash = manifest.get("feature_sha256")
        if (
            expected_hash
            and hashlib.sha256(feature_path.read_bytes()).hexdigest()
            != expected_hash
        ):
            raise ValueError(
                "model feature artifact checksum does not match: %s" % version
            )
        try:
            feature_space = json.loads(feature_path.read_text())
        except json.JSONDecodeError as error:
            raise ValueError(
                "model feature artifact is invalid: %s" % version
            ) from error
        expected_dim = manifest.get("input_dim")
        if expected_dim is not None and int(
            feature_space.get("input_dim", -1)
        ) != int(expected_dim):
            raise ValueError(
                "model feature dimension does not match manifest: %s" % version
            )
        if feature_space.get("model_type") and feature_space[
            "model_type"
        ] != manifest.get("model_type"):
            raise ValueError(
                "model feature type does not match manifest: %s" % version
            )
        if manifest.get("target_type", "item") != target_type:
            raise ValueError("model target does not match requested target")
        if feature_space.get("target_type", "item") != target_type:
            raise ValueError(
                "model feature target does not match requested target"
            )
        for field in ("catalog_version", "catalog_sha256"):
            if manifest.get(field) is not None and feature_space.get(
                field
            ) != manifest.get(field):
                raise ValueError(
                    "model %s does not match feature sidecar: %s"
                    % (field, version)
                )
        for field in ("feature_selection", "feature_definitions"):
            if manifest.get(field) is not None and manifest[
                field
            ] != feature_space.get(field):
                raise ValueError(
                    "model %s does not match feature sidecar" % field
                )
        return manifest

    @staticmethod
    def _validate_scope(scene, target_type):
        if target_type not in ("item", "user") or not re.fullmatch(
            r"[A-Za-z0-9_-]+", scene
        ):
            raise ValueError("invalid model scope")

    def _load(self, scene, manifest):
        version = manifest["version"]
        payload = json.dumps(
            {
                "type": manifest.get("model_type", "lr"),
                "model": "/models/releases/%s/%s/%s/%s"
                % (
                    manifest.get("target_type", "item"),
                    scene,
                    version,
                    manifest["model"],
                ),
                "feature": "/models/releases/%s/%s/%s/%s"
                % (
                    manifest.get("target_type", "item"),
                    scene,
                    version,
                    manifest["feature"],
                ),
                **(
                    {
                        "factor_dim": manifest.get("metrics", {}).get(
                            "factor_dim"
                        )
                    }
                    if manifest.get("model_type") == "fm"
                    else {}
                ),
            }
        ).encode()
        request = urllib.request.Request(
            self.rank_url + "/model/load",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                result = json.loads(response.read())
        except (urllib.error.URLError, json.JSONDecodeError) as error:
            raise RuntimeError(
                "rank-engine model activation failed: %s" % error
            ) from error
        if result.get("status") != "success":
            raise ActivationRejected(
                "rank-engine rejected model: %s" % result.get("message")
            )
        return result.get("data")

    @staticmethod
    def _read(path):
        try:
            return json.loads(path.read_text())
        except FileNotFoundError:
            return None

    @staticmethod
    def _write(path, value):
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(
                mode="w", dir=path.parent, delete=False
            ) as stream:
                temporary = Path(stream.name)
                json.dump(value, stream, indent=2, sort_keys=True)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, path)
            directory = os.open(path.parent, os.O_DIRECTORY)
            try:
                os.fsync(directory)
            finally:
                os.close(directory)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
