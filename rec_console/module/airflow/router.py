"""HTTP routes for the airflow module."""

from fastapi import APIRouter, HTTPException

from rec_console.api.schemas import ConfigRollbackRequest
from rec_console.infrastructure.client.airflow import (
    AirflowClient,
    AirflowError,
)
from rec_console.module.airflow.dag_config import DagConfigStore
from rec_console.module.airflow.schemas import (
    DagStateRequest,
    DagTriggerRequest,
    DailyRecallConfigRequest,
)
from rec_console.module.catalog.workflows import DEFAULTS

router = APIRouter()


@router.get("/api/airflow/dags")
def airflow_dags():
    return AirflowClient().dags()


@router.get("/api/airflow/dags/{dag_id}")
def airflow_dag(dag_id: str):
    client = AirflowClient()
    dag = client.dag(dag_id)
    tasks = client.dag_tasks(dag_id)
    config = (
        DagConfigStore(dag_id=dag_id).current()
        if dag_id in DEFAULTS
        else None
    )
    return {"dag": dag, "tasks": tasks.get("tasks", []), "config": config}


@router.patch("/api/airflow/dags/{dag_id}")
def airflow_dag_state(dag_id: str, request: DagStateRequest):
    return AirflowClient().update_dag(dag_id, request.is_paused)


@router.post("/api/airflow/dags/{dag_id}/runs")
def airflow_trigger(dag_id: str, request: DagTriggerRequest):
    return AirflowClient().trigger(dag_id, request.conf)


@router.get("/api/airflow/dags/{dag_id}/runs")
def airflow_runs(dag_id: str, limit: int = 20):
    return AirflowClient().runs(dag_id, min(max(limit, 1), 100))


@router.get("/api/airflow/dags/{dag_id}/runs/{run_id}/tasks")
def airflow_tasks(dag_id: str, run_id: str):
    return AirflowClient().tasks(dag_id, run_id)


@router.get("/api/airflow/dags/{dag_id}/runs/{run_id}/tasks/{task_id}/logs")
def airflow_task_logs(
    dag_id: str, run_id: str, task_id: str, try_number: int = 1
):
    return AirflowClient().logs(dag_id, run_id, task_id, max(try_number, 1))


def _update_config(dag_id, request):
    store = DagConfigStore(dag_id=dag_id)
    try:
        if isinstance(request, ConfigRollbackRequest):
            result = store.rollback(request.version)
        else:
            result = store.publish(request.model_dump())
    except (OSError, ValueError) as error:
        raise HTTPException(status_code=400, detail=str(error)) from error

    # The published file is durable even if Airflow cannot reparse it yet.
    try:
        AirflowClient().reparse(dag_id)
        result["airflow_reparse"] = "requested"
    except AirflowError as error:
        result["airflow_reparse"] = "pending"
        result["warning"] = str(error)
    return result


@router.get("/api/dag-configs/openrec_daily_recall")
def daily_recall_config():
    return DagConfigStore().current()


@router.post("/api/dag-configs/openrec_daily_recall/publish")
def publish_daily_recall_config(request: DailyRecallConfigRequest):
    return _update_config("openrec_daily_recall", request)


@router.post("/api/dag-configs/openrec_daily_recall/rollback")
def rollback_daily_recall_config(request: ConfigRollbackRequest):
    return _update_config("openrec_daily_recall", request)


@router.get("/api/dag-configs/openrec_daily_user_recall")
def daily_user_recall_config():
    return DagConfigStore(dag_id="openrec_daily_user_recall").current()


@router.post("/api/dag-configs/openrec_daily_user_recall/publish")
def publish_daily_user_recall_config(request: DailyRecallConfigRequest):
    return _update_config("openrec_daily_user_recall", request)


@router.post("/api/dag-configs/openrec_daily_user_recall/rollback")
def rollback_daily_user_recall_config(request: ConfigRollbackRequest):
    return _update_config("openrec_daily_user_recall", request)
