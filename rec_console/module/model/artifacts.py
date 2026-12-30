"""Verify immutable training artifacts before activation."""

import hashlib
import json
import re
from pathlib import Path


class ModelArtifacts:
    def __init__(self, artifact_root):
        self.artifact_root = artifact_root

    def list(self, scene, target_type):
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
        return releases

    def manifest(self, scene, version, target_type="item"):
        self.validate_scope(scene, target_type)
        if not re.fullmatch(r"[A-Za-z0-9_-]+", version):
            raise ValueError("invalid version")
        # Training artifacts stay on the model volume.
        directory = self.artifact_root / target_type / scene / version
        path = directory / "manifest.json"
        try:
            manifest = json.loads(path.read_text(encoding="utf-8"))
        except FileNotFoundError:
            manifest = None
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
                or not (directory / name).is_file()
            ):
                raise ValueError("model artifact is incomplete: %s" % version)
        feature_path = directory / manifest["feature"]
        model_path = directory / manifest["model"]
        with model_path.open("rb") as checkpoint:
            model_hash = hashlib.file_digest(checkpoint, "sha256").hexdigest()
        if manifest.get("model_sha256") not in (None, model_hash):
            raise ValueError("model checkpoint checksum does not match")
        feature_bytes = feature_path.read_bytes()
        feature_hash = hashlib.sha256(feature_bytes).hexdigest()
        expected_hash = manifest.get("feature_sha256")
        if expected_hash and feature_hash != expected_hash:
            raise ValueError(
                "model feature artifact checksum does not match: %s" % version
            )
        try:
            feature_space = json.loads(feature_bytes)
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
        digests = {"model": model_hash, "feature": feature_hash}
        return dict(manifest, digests=digests)

    @staticmethod
    def validate_scope(scene, target_type):
        if target_type not in ("item", "user") or not re.fullmatch(
            r"[A-Za-z0-9_-]+", scene
        ):
            raise ValueError("invalid model scope")
