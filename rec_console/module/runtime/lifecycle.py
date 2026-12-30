"""Durable routing and runtime lifecycle mutations."""

from rec_console.infrastructure.client.rec_server import RecServerError
from rec_console.infrastructure.database.records import digest, now
from rec_console.module.runtime.repository import PendingConflict, Releases


def reconcile(repo, actual):
    pending = repo.pending()
    if pending and pending["config"] == actual:
        repo.accept(dict(version=pending["version"], config=actual,
                         published_at=now()), pending)
        return True
    return False


def _acknowledged(repo, result, desired):
    if not isinstance(result, dict):
        return False
    if repo.kind == "routing":
        return result == desired
    if "experiments" in result:
        return state(result, repo.resource) == desired
    return (result.get("experiment") == repo.resource and desired["exists"]
            and result.get("enabled") == desired["enabled"])


def mutate(repo, action, desired, read, call):
    if (pending := repo.pending()):
        actual = read()
        if reconcile(repo, actual) and pending["config"] == desired:
            return actual
        raise PendingConflict("先前的变更尚未核对，请刷新运行状态")
    intent = repo.begin(action, dict(version=digest(desired), config=desired))
    try:
        result = call()
    except RecServerError as error:
        if error.status in (400, 401, 403, 404, 409, 422):
            repo.reject(intent)
        raise
    # A read through the gateway can reach a peer that is still catching up.
    actual = desired if _acknowledged(repo, result, desired) else read()
    if not reconcile(repo, actual):
        raise PendingConflict("目标服务尚未确认本次变更")
    return result


def routing_repo(root):
    return Releases("routing", "item", root / "routing")


def lifecycle_repo(root, name):
    return Releases("lifecycle", name, root / "lifecycle" / name)


def state(overview, name):
    value = overview["experiments"].get(name)
    return {"exists": False} if value is None else {
        "exists": True, "enabled": value["enabled"]}


def reconcile_overview(root, overview):
    if "routing" in overview:
        repo = routing_repo(root)
        routing = overview["routing"]
        if not reconcile(repo, routing) and repo.sql:
            version = digest(routing)
            if not repo.current() and not repo.pending():
                repo.accept(dict(version=version, config=routing))
            else:
                repo.observe(version, version)
    # A successful delete removes the name from the editor's selector.
    # Reconcile it even when the operator is viewing another graph.
    if "experiments" in overview:
        names = Releases.pending_resources("lifecycle", root / "lifecycle")
        for name in names:
            reconcile(lifecycle_repo(root, name), state(overview, name))


def configure(store, config):
    desired = {
        "param": config["param"].strip() or "ab",
        "defaultExperiment": config["defaultExperiment"].strip() or "default",
        "routes": {k.strip(): v for k, v in config["routes"].items()},
    }
    return mutate(routing_repo(store.root), "configure", desired,
                  lambda: store.client.current()["routing"],
                  lambda: store.client.configure_routing(config))


def change(store, name, action, enabled=False):
    if store.releases(name).pending():
        raise PendingConflict("运行图尚未确认")
    client = store.client
    if action == "create":
        def apply():
            return client.create_experiment(name)
    elif action == "delete":
        def apply():
            return client.delete_experiment(name)
    else:
        def apply():
            return client.set_experiment_enabled(name, enabled)
    desired = {"exists": False} if action == "delete" else {
        "exists": True, "enabled": enabled}
    return mutate(lifecycle_repo(store.root, name), action, desired,
                  lambda: state(client.current(), name), apply)
