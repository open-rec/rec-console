# Airflow automation

[OpenRec Console](../README.md)

**Airflow 自动化** groups workflows by daily recall, model training, rollback and cluster maintenance.
DAGs without a built-in category appear under **其他任务**. Select a workflow to inspect dependencies,
run history, task attempts and logs, or to pause, enable and trigger it. An empty trigger uses the
DAG defaults. Supply a JSON object under **运行参数** to override individual run parameters.

For daily item or user recall, select **每日召回 → 物品召回 / 用户召回 → 调度配置** to edit the
algorithm order, schedule, default revision, retention and retries. Each DAG has its own publication
history and rollback. Compare a retained version with the published settings before rollback.
The editor flags a mismatch between the recorded configuration and the shared file. The editors remain available if Airflow is unreachable. A saved configuration
with a pending reparse takes effect when Airflow next parses its read-only template.

The console uses Airflow 3's authenticated public REST API. The existing `airflow` and `dag`
capabilities still guard execution and configuration endpoints respectively.

The backend bundles `rec_console/resources/workflows.json` for independent builds. To
change this file, edit `deploy/cluster/airflow/dags/openrec_workflows/catalog.json` in the
sibling `openrec` repository, then run `python3 deploy/cluster/airflow/publish_catalog.py`
from that repository and include the generated JSON in the console change. The
published settings for each DAG remain separate from the catalog.
