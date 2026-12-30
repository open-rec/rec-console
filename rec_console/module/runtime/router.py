"""HTTP routes for the serving module."""

from contextlib import contextmanager

from fastapi import APIRouter, HTTPException, Query

from rec_console.api.middleware import allowed
from rec_console.infrastructure.client.rec_server import RecServerError
from rec_console.infrastructure.lock import writer
from rec_console.module.runtime import lifecycle, queries
from rec_console.module.runtime.schemas import (
    GraphRollbackRequest,
    GraphTarget,
    ServingGraphExperimentRequest,
    ServingGraphExperimentStateRequest,
    ServingGraphPublishRequest,
    ServingGraphRoutingRequest,
)
from rec_console.module.runtime.service import ServingGraphStore

router = APIRouter()


@router.get("/api/serving-graph")
@writer.serialized
def serving_graph(experiment: str = "default", target: GraphTarget = "item"):
    try:
        return ServingGraphStore(target=target).current(experiment)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@router.get("/api/serving-graph/components")
def graph_components(target: GraphTarget = "item"):
    return ServingGraphStore(target=target).client.components()


@contextmanager
def graph_errors():
    try:
        yield
    except RecServerError as error:
        if error.status not in (400, 409, 422):
            raise
        raise HTTPException(status_code=error.status,
                            detail=str(error)) from error
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except OSError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error


@router.post("/api/serving-graph/validate")
def validate_serving_graph(request: ServingGraphPublishRequest):
    with graph_errors():
        store = ServingGraphStore(target=request.target)
        return store.client.check_graph(store.validate(request.graph))


@router.post("/api/serving-graph/publish")
@writer.serialized
def publish_serving_graph(request: ServingGraphPublishRequest):
    with graph_errors():
        return ServingGraphStore(target=request.target).publish(
            request.graph, request.experiment, request.expected)


@router.post("/api/serving-graph/rollback")
@writer.serialized
def rollback_serving_graph(request: GraphRollbackRequest):
    with graph_errors():
        return ServingGraphStore(target=request.target).rollback(
            request.version, request.experiment, request.expected)


@router.put("/api/serving-graph/routing")
@writer.serialized
def configure_serving_graph_routing(request: ServingGraphRoutingRequest):
    return lifecycle.configure(ServingGraphStore(), request.model_dump())


@router.post("/api/serving-graph/experiments")
@writer.serialized
def create_serving_graph_experiment(request: ServingGraphExperimentRequest):
    try:
        return lifecycle.change(ServingGraphStore(), request.name, "create")
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@router.put("/api/serving-graph/experiments/{experiment}/enabled")
@writer.serialized
def set_serving_graph_experiment_enabled(
    experiment: str, request: ServingGraphExperimentStateRequest
):
    try:
        return ServingGraphStore().set_experiment_enabled(
            experiment, request.enabled
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@router.delete("/api/serving-graph/experiments/{experiment}")
@writer.serialized
def delete_serving_graph_experiment(experiment: str):
    try:
        return lifecycle.change(ServingGraphStore(), experiment, "delete")
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@router.get("/api/runtime/sync")
def sync():
    return queries.synchronization()


@router.get("/api/runtime/{kind}")
def publications(kind: str,
                 resource: str = Query(min_length=1, max_length=256),
                 limit: int = Query(20, ge=1, le=100)):
    allowed(kind)
    return queries.publications(kind, resource, limit)
