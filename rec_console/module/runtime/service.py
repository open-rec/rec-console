"""Manage graph versions without writing to rec-server's runtime tables."""

import re
from datetime import datetime, timezone

from rec_console.config import data_directory
from rec_console.infrastructure.client.rec_server import (
    RecServerClient,
    RecServerError,
)
from rec_console.infrastructure.database.records import now
from rec_console.module.runtime import lifecycle
from rec_console.module.runtime.repository import PendingConflict, Releases


class ServingGraphStore:
    EXPERIMENT_NAME = re.compile(r"^[A-Za-z][A-Za-z0-9_]{0,63}$")

    def __init__(self, client=None, data_dir=None, target="item"):
        if target not in ("item", "user"):
            raise ValueError("unknown graph target")
        self.target = target
        self.client = client or RecServerClient(target=target)
        self.root = data_directory(data_dir) / "serving_graph"

    def releases(self, experiment):
        if self.target == "user":
            if experiment != "default":
                raise ValueError(
                    "user graphs support the default runtime only")
            return Releases("graph", "user:default", self.root / "user")
        return Releases("graph", experiment, self._experiment_root(experiment))

    @staticmethod
    def _experiment(repo):
        return "default" if repo.resource == "user:default" else repo.resource

    def _confirm(self, repo, intent, runtime):
        name = self._experiment(repo)
        if (not runtime or runtime.get("version") != intent["version"]
                or runtime.get("experiment", name) != name
                or not runtime.get("graph") or not runtime.get("checksum")
                or (intent.get("checksum")
                    and runtime["checksum"] != intent["checksum"])):
            return None
        # A partial acknowledgement must never confirm a topology change.
        expected = intent["graph"]
        actual = runtime["graph"]
        if "nodes" not in expected and actual != expected:
            return None
        if expected.get("edges") != actual.get("edges"):
            return None
        nodes = {n["name"]: n for n in actual.get("nodes", [])}
        if len(nodes) != len(expected.get("nodes", [])):
            return None
        for node in expected.get("nodes", []):
            observed = nodes.get(node["name"], {})
            if any(node[k] != observed.get(k)
                   for k in ("clazz", "open", "timeout")):
                return None
        release = dict(version=intent["version"], checksum=runtime["checksum"],
                       graph=runtime["graph"], experiment=name,
                       published_at=runtime.get("loadedAt") or now())
        repo.accept(release, intent)
        return release

    def _observe(self, experiment):
        repo = self.releases(experiment)
        overview = self.client.current()
        members = overview.get("experiments")
        if self.target == "item":
            lifecycle.reconcile_overview(self.root, overview)
        if experiment == "default":
            runtime = overview
        elif members is not None:
            if experiment not in members:
                raise ValueError("unknown experiment: " + experiment)
            runtime = members[experiment]
            if not runtime.get("graph"):
                runtime = self.client.current(experiment)
        else:
            runtime = self.client.current(experiment)
        intent = repo.pending()
        version = runtime.get("version") or "classpath-default"
        if intent:
            self._confirm(repo, intent, runtime)
        elif (version != "draft" and runtime.get("graph")
              and not repo.current()):
            repo.accept(dict(version=version, graph=runtime["graph"],
                             checksum=runtime.get("checksum"),
                             published_at=runtime.get("loadedAt") or now()))
        repo.observe(version, runtime.get("checksum"))
        return runtime, overview

    def current(self, experiment="default"):
        runtime, overview = self._observe(experiment)
        repo = self.releases(experiment)
        version = runtime.get("version") or "classpath-default"
        return dict(version=version, checksum=runtime.get("checksum"),
                    loaded_at=runtime.get("loadedAt"),
                    graph=runtime.get("graph"),
                    experiment=experiment, history=repo.history(),
                    publication=repo.status(version, runtime.get("checksum")),
                    experiments=overview.get("experiments"),
                    routing=overview.get("routing"))

    def _activate(self, repo, release, action, expected=None):
        intent = repo.begin(action, release)
        try:
            options = {"expected": expected} if expected else {}
            runtime = self.client.activate(
                release["graph"], release["version"], self._experiment(repo),
                **options)
        except RecServerError as error:
            if error.status in (400, 401, 403, 404, 409, 422):
                repo.reject(intent)
            raise
        result = self._confirm(repo, intent, runtime)
        if not result:
            raise PendingConflict("在线版本或校验值尚未确认，请重新读取运行图")
        return dict(result, history=repo.history())

    def publish(self, graph, experiment="default", expected=None):
        validated = self.validate(graph)
        repo = self.releases(experiment)
        pending = repo.pending()
        self._observe(experiment)
        if pending:
            if (not repo.pending() and pending["operation"] == "publish"
                    and pending["graph"] == validated):
                return dict(repo.current(), history=repo.history())
            raise PendingConflict("上一操作需要确认，请刷新后重试")
        version = datetime.now(timezone.utc).strftime("graph-%Y%m%dT%H%M%S%fZ")
        return self._activate(repo, dict(version=version, graph=validated),
                              "publish", expected)

    def rollback(self, version=None, experiment="default", expected=None):
        repo = self.releases(experiment)
        pending = repo.pending()
        runtime, _ = self._observe(experiment)
        if pending:
            if (not repo.pending() and pending["operation"] == "rollback"
                    and version in (None, pending["version"])):
                return dict(repo.current(), history=repo.history())
            raise PendingConflict("上一操作需要确认，请刷新后重试")
        retained = repo.history(version)
        target = next((r for r in retained if version or
                       r["version"] != runtime.get("version")), None)
        if not target:
            raise ValueError(
                "serving graph rollback target is not retained: %s" % version)
        return self._activate(repo, target, "rollback", expected)

    def history(self, experiment="default"):
        return self.releases(experiment).history()

    def set_experiment_enabled(self, experiment, enabled):
        repo = self.releases(experiment)
        if enabled and experiment != "default":
            members = self.client.current()["experiments"]
            if (experiment not in members
                    or members[experiment].get("version") == "draft"):
                release = repo.current()
                if not release or release["version"] == "draft":
                    raise ValueError("experiment has no retained graph")
                if experiment not in members:
                    lifecycle.change(self, experiment, "create")
                self._activate(repo, release, "restore")
        return lifecycle.change(self, experiment,
                                "enable" if enabled else "disable", enabled)

    def _experiment_root(self, experiment):
        if experiment == "default":
            return self.root
        safe = str(experiment)
        if not self.EXPERIMENT_NAME.fullmatch(safe):
            raise ValueError(
                "experiment name must start with a letter and contain only "
                "letters, numbers and underscores"
            )
        return self.root / "experiments" / safe

    @staticmethod
    def validate(graph):
        if not isinstance(graph, dict):
            raise ValueError("serving graph must be a JSON object")
        nodes, edges = graph.get("nodes"), graph.get("edges")
        if not isinstance(nodes, list) or not nodes:
            raise ValueError("serving graph nodes must be a non-empty array")
        if not isinstance(edges, list) or not edges:
            raise ValueError("serving graph edges must be a non-empty array")
        names = [node.get("name") for node in nodes if isinstance(node, dict)]
        if (len(names) != len(nodes)
                or any(not isinstance(n, str) or not n for n in names)
                or len(set(names)) != len(names)):
            raise ValueError(
                "serving graph node names must be present and unique")
        for node in nodes:
            if not node.get("clazz") or not isinstance(node.get("open"), bool):
                raise ValueError(
                    "each serving graph node requires clazz and boolean open")
            if (not isinstance(node.get("timeout"), int)
                    or isinstance(node["timeout"], bool)
                    or node["timeout"] <= 0):
                raise ValueError(
                    "each serving graph node timeout must be "
                    "a positive integer"
                )
        known = set(names)
        seen = set()
        for edge in edges:
            if not isinstance(edge, dict) or not all(
                    isinstance(edge.get(k), str) and edge[k] in known
                    for k in ("from", "to")):
                raise ValueError(
                    "each serving graph edge must reference existing nodes")
            pair = (edge["from"], edge["to"])
            if pair[0] == pair[1] or pair in seen:
                raise ValueError("duplicate or self-referencing edge")
            seen.add(pair)
        return graph
