"""HTTP routes for the model module."""

from fastapi import APIRouter, HTTPException

from rec_console.infrastructure.client.http import UpstreamError
from rec_console.module.model.releases import ModelReleaseStore
from rec_console.module.model.schemas import (
    ModelPublishRequest,
    ModelRollbackRequest,
    ModelTrainingRequest,
)
from rec_console.module.model.training import ModelTraining
from rec_console.module.runtime.repository import PendingConflict

router = APIRouter()


def _model_call(operation, *args):
    try:
        return operation(*args)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except (UpstreamError, PendingConflict):
        raise
    except (OSError, RuntimeError) as error:
        raise UpstreamError(str(error)) from error


@router.get("/api/models/releases/{scene}")
def model_releases(scene: str, target_type: str = "item"):
    return _model_call(ModelReleaseStore().list, scene, target_type)


@router.get("/api/models/features")
def model_features():
    return _model_call(ModelTraining().catalog)


@router.get("/api/models/runtime")
def model_runtime():
    return _model_call(ModelTraining().runtime)


@router.post("/api/models/training")
def model_training(request: ModelTrainingRequest):
    return _model_call(ModelTraining().submit, request.model_dump(mode="json"))


@router.get("/api/models/training")
def model_training_runs():
    return _model_call(ModelTraining().runs)


@router.post("/api/models/releases/publish")
def publish_model(request: ModelPublishRequest):
    return _model_call(
        ModelReleaseStore().publish,
        request.scene, request.version, request.target_type,
    )


@router.post("/api/models/releases/rollback")
def rollback_model(request: ModelRollbackRequest):
    return _model_call(
        ModelReleaseStore().rollback,
        request.scene, request.target_version, request.target_type,
    )
