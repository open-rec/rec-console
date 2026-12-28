# rec-console v0.2.4

**Airflow 自动化** now brings DAG settings, schedules, runs, task logs and rollback
into one page. Cluster users can browse by workflow type. Custom DAGs appear
under **其他任务**. Existing `/api/airflow` and `/api/dag-configs` routes still work.

- The console and the OpenRec DAGs share the workflow catalog. Item and user
  recall settings keep their independent release histories.
- The seven pages share request handling and keyboard-accessible confirmation
  dialogs. Feature selections stay with the selected model and ranking target.
- JSON clients receive HTTP 504 for upstream timeouts and 502 for other
  upstream failures. If activation loses its reply, check the pending model
  against rank-engine before retrying.

Rebuild the console with the [OpenRec v0.2.4 distribution](https://github.com/open-rec/openrec/tree/v0.2.4).
Keep the console history and DAG configuration volumes. Standalone continues
to run without Airflow. See the [component guide](README.md) for configuration.
