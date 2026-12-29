"""HTTP routes for the serving module."""

from fastapi import APIRouter, HTTPException

from rec_console.config.schemas import ConfigRollbackRequest
from rec_console.infrastructure import metadata
from rec_console.module.serving.schemas import (
    ServingGraphExperimentRequest,
    ServingGraphExperimentStateRequest,
    ServingGraphPublishRequest,
    ServingGraphRoutingRequest,
)
from rec_console.module.serving.service import ServingGraphStore

router = APIRouter()


@router.get("/api/serving-graph")
@metadata.serialized
def serving_graph(experiment: str = "default"):
    try:
        return ServingGraphStore().current(experiment)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error


@router.post("/api/serving-graph/publish")
@metadata.serialized
def publish_serving_graph(request: ServingGraphPublishRequest):
    try:
        return ServingGraphStore().publish(request.graph, request.experiment)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except OSError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error


@router.post("/api/serving-graph/rollback")
@metadata.serialized
def rollback_serving_graph(request: ConfigRollbackRequest):
    try:
        return ServingGraphStore().rollback(
            request.version, getattr(request, "experiment", "default")
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except OSError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error


@router.put("/api/serving-graph/routing")
@metadata.serialized
def configure_serving_graph_routing(request: ServingGraphRoutingRequest):
    return ServingGraphStore().client.configure_routing(
        request.model_dump()
    )


@router.post("/api/serving-graph/experiments")
@metadata.serialized
def create_serving_graph_experiment(request: ServingGraphExperimentRequest):
    return ServingGraphStore().client.create_experiment(request.name)


@router.put("/api/serving-graph/experiments/{experiment}/enabled")
@metadata.serialized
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
@metadata.serialized
def delete_serving_graph_experiment(experiment: str):
    return ServingGraphStore().client.delete_experiment(experiment)
