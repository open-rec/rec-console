"""Shared state directory configuration."""

import os
from pathlib import Path


def data_directory(override=None):
    """Resolve shared state storage, retaining the legacy environment alias."""
    return Path(
        override
        or os.environ.get("REC_CONSOLE_DATA_DIR")
        or os.environ.get("REC_CONSOLE_DATA")
        or "/var/lib/rec-console"
    )


def metadata_url():
    return os.environ.get("OPENREC_METADATA_URL", "")


DEFAULTS = {
    "AIRFLOW_PASSWORD": None,
    "AIRFLOW_PASSWORD_FILE": (
        "/opt/airflow-logs/simple_auth_manager_passwords.json.generated"
    ),
    "AIRFLOW_URL": 'http://airflow-api-server:8080',
    "AIRFLOW_USERNAME": 'admin',
    "ANALYTICS_CACHE_SECONDS": '300',
    "DAG_CONFIG_DIR": '/opt/openrec/dag-config',
    "EMBEDDING_DIMENSIONS": '1024',
    "EMBEDDING_MODEL": 'Qwen/Qwen3-Embedding-0.6B',
    "ES_HOST": 'https://elasticsearch:9200',
    "ES_PASSWORD": 'openrec-es-password',
    "ES_USER": 'elastic',
    "ES_VERIFY_CERTS": 'false',
    "GRAFANA_URL": 'http://grafana:3000',
    "MODEL_ARTIFACT_ROOT": '/models/releases',
    "OPENREC_FACT_REPLICAS": '',
    "RANK_ENGINE_URL": 'http://rank-engine:8123',
    "REC_ALGORITHM_URL": 'http://rec-algorithm-runner:8090',
    "REC_SERVER_URL": 'http://rec-server:13579',
    "SERVING_GRAPH_TOKEN": 'openrec-serving-graph-token-change-me',
}


def setting(name):
    """Resolve settings at use time for CLI commands and workers."""
    return os.environ.get(name, DEFAULTS[name])
