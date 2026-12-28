"""Expose console configuration to the frontend."""

from fastapi import APIRouter

from rec_console.config import console_config
from rec_console.config.workflows import CATALOG

router = APIRouter()


@router.get("/api/config")
def config():
    settings = console_config()
    if settings["mode"] == "cluster":
        settings["catalog"] = CATALOG
    return settings
