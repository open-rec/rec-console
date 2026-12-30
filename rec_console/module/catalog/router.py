"""Expose console configuration to the frontend."""

from fastapi import APIRouter, Query

from rec_console.api.middleware import allowed
from rec_console.config import console_config
from rec_console.module.catalog import repository
from rec_console.module.catalog.workflows import CATALOG

router = APIRouter()


@router.get("/api/config")
def config():
    settings = console_config()
    if settings["mode"] == "cluster":
        repository.workflows()
        settings["catalog"] = CATALOG
    return settings


@router.get("/api/catalog/{kind}")
def catalog(kind: str, resource: str = "",
            limit: int = Query(50, ge=1, le=200)):
    allowed(kind)
    if kind in ("workflow", "algorithm"):
        repository.workflows()
    return {"versions": repository.versions(kind, resource, limit)}
