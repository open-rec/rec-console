"""Shared console configuration."""

from rec_console.config.capabilities import (
    ALL_FEATURES,
    STANDALONE_FEATURES,
    console_config,
    deployment_mode,
    enabled_features,
)
from rec_console.config.settings import data_directory

__all__ = ["ALL_FEATURES", "STANDALONE_FEATURES", "console_config",
           "deployment_mode", "enabled_features", "data_directory"]
