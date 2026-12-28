# Management API

[OpenRec Console](../README.md)

Use the local [API reference](http://127.0.0.1:8095/docs) for request and response schemas.

```text
POST /api/recall/releases/prepare
POST /api/recall/releases/activate
POST /api/recall/releases/rollback
POST /api/recall/releases/switch
GET  /api/recall/releases/{algorithm}
GET  /api/recall/preview/{hot|new}?scene=scene_0&size=10

GET   /api/airflow/dags
GET   /api/airflow/dags/{dag_id}
PATCH /api/airflow/dags/{dag_id}
POST  /api/airflow/dags/{dag_id}/runs
GET   /api/airflow/dags/{dag_id}/runs
GET   /api/airflow/dags/{dag_id}/runs/{run_id}/tasks
GET   /api/airflow/dags/{dag_id}/runs/{run_id}/tasks/{task_id}/logs

GET  /api/dag-configs/openrec_daily_recall
POST /api/dag-configs/openrec_daily_recall/publish
POST /api/dag-configs/openrec_daily_recall/rollback
GET  /api/dag-configs/openrec_daily_user_recall
POST /api/dag-configs/openrec_daily_user_recall/publish
POST /api/dag-configs/openrec_daily_user_recall/rollback

GET  /api/serving-graph
POST /api/serving-graph/publish
POST /api/serving-graph/rollback

GET  /api/models/releases/{scene}
POST /api/models/releases/publish
POST /api/models/releases/rollback

GET  /api/analytics/business?date_from=...&date_to=...&scene=...

GET  /api/entities/users/{user_id}
GET  /api/entities/users?name=...&city=...&country=...&tag=...&scene=...
GET  /api/entities/items/{item_id}
GET  /api/entities/items?title=...&category=...&tag=...&scene=...
GET  /api/entities/events?user_id=...&scene=...&event_type=...&item_id=...&start_time=...&end_time=...
```

## Experiments and model training

```text
GET  /api/experiments
POST /api/experiments/{ab_id}/preview
GET  /api/experiments/{ab_id}/reports
POST /api/experiments/{ab_id}/reports?revision=1
GET  /api/models/features
GET  /api/models/runtime
GET  /api/models/training
POST /api/models/training
```
