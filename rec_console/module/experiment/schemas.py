from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Definition(Input):
    name: str = Field(min_length=1, max_length=80)
    owner: str = Field(min_length=1, max_length=80)
    hypothesis: str = Field(min_length=1, max_length=500)
    scene: str = Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")
    attribute: str = Field(
        default="", pattern=r"^([a-zA-Z][a-zA-Z0-9_]{0,63})?$")
    value: str = Field(default="", max_length=128)
    trafficBps: int = Field(default=1000, ge=1, le=10000)
    bWeightBps: int = Field(default=5000, ge=1, le=9999)
    a: str = "default"
    b: str = "default"
    minUsers: int = Field(default=1000, ge=100, le=100000000)
    minLiftBps: int = Field(default=0, ge=0, le=10000)
    maxP99: int = Field(default=1000, gt=0)
    hours: int = Field(default=24, ge=1, le=2160)


class Create(Input):
    key: str = Field(min_length=1, max_length=128)
    definition: Definition


class Action(Input):
    key: str = Field(min_length=1, max_length=128)
    expectedRevision: int
    expectedVersion: int
    action: Literal["start", "pause", "stop", "revise", "rename",
                    "promote", "rollback", "restore"]
    actor: str = Field(min_length=1, max_length=80)
    reason: str = Field(min_length=1, max_length=500)
    sampleUser: str = Field(default="user_0", min_length=1, max_length=128)
    name: str = Field(default="", max_length=80)
    definition: Definition | None = None
    reportId: str = ""
    watermarkConfirmed: bool = False


class Preview(Input):
    userId: str = Field(min_length=1, max_length=128)
    scene: str
    params: dict[str, str] = Field(default_factory=dict)
