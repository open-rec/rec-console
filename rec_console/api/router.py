"""Bind the existing business routes without changing public URLs."""

from fastapi import APIRouter

from rec_console.module.airflow.router import router as airflow_router
from rec_console.module.analytics.router import router as analytics_router
from rec_console.module.catalog.router import router as config_router
from rec_console.module.entities.router import router as entities_router
from rec_console.module.experiment.router import router as experiments_router
from rec_console.module.model.router import router as model_router
from rec_console.module.monitor.router import router as monitor_router
from rec_console.module.recall.router import router as recall_router
from rec_console.module.runtime.router import router as serving_router

router = APIRouter()
for group in (
    config_router,
    recall_router,
    model_router,
    entities_router,
    airflow_router,
    serving_router,
    experiments_router,
    analytics_router,
    monitor_router,
):
    router.include_router(group)
