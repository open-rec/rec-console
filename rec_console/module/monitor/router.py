"""HTTP routes for the monitor module."""

import urllib.request

from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

from rec_console.config import console_config
from rec_console.config.settings import setting
from rec_console.infrastructure.client.airflow import AirflowClient
from rec_console.infrastructure.client.http import Timeout, fetch
from rec_console.infrastructure.database import metadata
from rec_console.module.recall.service import create_manager
from rec_console.module.runtime.service import ServingGraphStore

router = APIRouter()


@router.get("/ready")
def ready():
    """Limit frequent load balancer probes to this replica and its registry."""
    if metadata.url():
        try:
            with metadata.connection() as db:
                db.execute(
                    "SELECT 1 FROM console_runtime LIMIT 1").fetchone()
        except Exception as error:
            raise HTTPException(503, detail="Metadata unavailable") from error
    return {"status": "ok"}


@router.get("/health")
def health():
    ready()
    config = console_config()
    manager = create_manager() if config["features"]["recall"] else None
    try:
        if manager:
            manager.client.info()
        if config["features"]["airflow"]:
            AirflowClient().dags()
        ServingGraphStore().client.current()
        dependencies = {"rec_server": "ready"}
        if manager:
            dependencies["elasticsearch"] = "ready"
        if config["features"]["airflow"]:
            dependencies["airflow"] = "ready"
        return {"status": "ok", "mode": config["mode"], **dependencies}
    except Exception as error:
        raise HTTPException(
            status_code=503,
            detail="Console dependency is unavailable: %s" % error,
        ) from error
    finally:
        if manager:
            manager.client.close()


@router.get("/grafana/{path:path}")
@router.post("/grafana/{path:path}")
async def grafana_proxy(path: str, request: Request):
    """
    Expose Grafana through the console origin so remote browsers never use
    loopback URLs.
    """
    base = setting("GRAFANA_URL").rstrip("/")
    query = ("?" + request.url.query) if request.url.query else ""
    body = await request.body()
    upstream = urllib.request.Request(
        "%s/grafana/%s%s" % (base, path, query),
        data=body or None,
        method=request.method,
        headers={
            "Accept": request.headers.get("accept", "*/*"),
            "Content-Type": request.headers.get(
                "content-type", "application/json"
            ),
        },
    )
    # Both DNS resolution and reading the response can block. Keep the
    # console's event loop available even when Grafana is unreachable.
    return await run_in_threadpool(_fetch_grafana, upstream)


def _fetch_grafana(upstream):
    result = fetch(upstream, service="Grafana", timeout=Timeout.GRAFANA)
    headers = {
        name: value
        for name, value in (result.headers or {}).items()
        if name.lower() in ("content-type", "cache-control", "location")
    }
    return Response(result.body, status_code=result.status, headers=headers)
