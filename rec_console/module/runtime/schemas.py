"""Serving API request models."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field

from rec_console.api.schemas import ConfigRollbackRequest

GraphTarget = Literal["item", "user"]
Checksum = Annotated[str, Field(pattern=r"^sha256:[0-9a-f]{64}$")]


class GraphRollbackRequest(ConfigRollbackRequest):
    target: GraphTarget = "item"
    expected: Checksum | None = None


class ServingGraphPublishRequest(BaseModel):
    graph: dict
    target: GraphTarget = "item"
    expected: Checksum | None = None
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
