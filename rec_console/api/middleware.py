"""Enforce deployment capabilities for all console API modules."""

from fastapi import HTTPException, Request
from fastapi.responses import Response

from rec_console.config import console_config
from rec_console.infrastructure import audit

FEATURE_PATHS = {
    "/api/recall/": "recall",
    "/api/entities/": "entities",
    "/api/serving-graph": "serving",
    "/api/experiments": "serving",
    "/api/dag-configs/": "dag",
    "/api/airflow/": "airflow",
    "/api/analytics/": "analytics",
    "/api/models/": "model",
    "/grafana/": "monitor",
}


async def reject_disabled_features(request: Request, call_next):
    features = console_config()["features"]
    for prefix, feature in FEATURE_PATHS.items():
        if request.url.path.startswith(prefix) and not features[feature]:
            return Response(
                content=(
                    '{"detail":"feature is only supported in cluster mode"}'
                ),
                status_code=404,
                media_type="application/json",
            )
    return await call_next(request)


async def attribution(request, call_next):
    who = request.headers.get("x-openrec-actor", "").strip()[:80]
    why = request.headers.get("x-openrec-reason", "").strip()[:500]
    user = audit.actor.set(who or "console")
    note = audit.reason.set(why)
    try:
        return await call_next(request)
    finally:
        audit.actor.reset(user)
        audit.reason.reset(note)


def allowed(kind):
    if kind not in ("graph", "lifecycle", "routing", "experiment", "plans"):
        if (console_config()["mode"] != "cluster" or kind not in (
                "workflow", "algorithm", "model", "feature", "dag",
                "recall", "legacy_model")):
            raise HTTPException(404, detail="Unknown resource")
