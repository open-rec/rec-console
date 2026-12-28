"""Serving API request models."""

from pydantic import BaseModel, Field


class ServingGraphPublishRequest(BaseModel):
    graph: dict
    experiment: str = "default"


class ServingGraphRoutingRequest(BaseModel):
    param: str = "ab"
    defaultExperiment: str = "default"
    sampleUser: str = Field(default="user_0", min_length=1, max_length=128)
    sampleScene: str = Field(default="scene_0", min_length=1, max_length=64)
    routes: dict[str, str] = Field(default_factory=dict)


class ServingGraphExperimentRequest(BaseModel):
    name: str


class ServingGraphExperimentStateRequest(BaseModel):
    enabled: bool
