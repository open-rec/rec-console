"""Airflow API request models."""

from pydantic import BaseModel, Field

from rec_console.module.airflow.dag_config import DEFAULT_DAILY_RECALL


class DagStateRequest(BaseModel):
    is_paused: bool


class DagTriggerRequest(BaseModel):
    conf: dict = Field(default_factory=dict)


class DailyRecallConfigRequest(BaseModel):
    schedule: str
    algorithms: list[str]
    default_revision: str = DEFAULT_DAILY_RECALL["default_revision"]
    max_index_versions: int = DEFAULT_DAILY_RECALL["max_index_versions"]
    retries: int = DEFAULT_DAILY_RECALL["retries"]
    retry_delay_minutes: int = DEFAULT_DAILY_RECALL["retry_delay_minutes"]
