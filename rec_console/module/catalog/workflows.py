"""Read the bundled catalog produced by openrec/deploy/cluster/airflow."""

import json
from pathlib import Path

CATALOG = json.loads(
    (Path(__file__).resolve().parents[2] / "resources" /
     "workflows.json").read_text(encoding="utf-8")
)
WORKFLOWS = {
    item["id"]: item
    for group in CATALOG["groups"]
    for item in group["items"]
}
DEFAULTS = {
    dag_id: item["defaults"]
    for dag_id, item in WORKFLOWS.items()
    if "defaults" in item
}
LIMITS = CATALOG["limits"]
