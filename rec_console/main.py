"""OpenRec console ASGI application."""

from pathlib import Path

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from rec_console.api import exceptions, middleware
from rec_console.api.router import router
from rec_console.infrastructure.client.http import UpstreamError
from rec_console.module.runtime.repository import PendingConflict

app = FastAPI(title="OpenRec Console", version="0.2.7")
app.middleware("http")(middleware.reject_disabled_features)
app.middleware("http")(middleware.attribution)
app.add_exception_handler(UpstreamError, exceptions.upstream_error)
app.add_exception_handler(PendingConflict, exceptions.conflict)
app.include_router(router)

STATIC_DIR = Path(__file__).parent / "static"
if STATIC_DIR.is_dir():
    app.mount(
        "/", StaticFiles(directory=STATIC_DIR, html=True), name="console-ui"
    )
