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

GET  /api/serving-graph?target=item&experiment=default
GET  /api/serving-graph/components?target=item
POST /api/serving-graph/validate
PUT  /api/serving-graph/routing
POST /api/serving-graph/experiments
PUT  /api/serving-graph/experiments/{experiment}/enabled
DELETE /api/serving-graph/experiments/{experiment}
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

### Serving graph requests

`target` defaults to `item`. The `user` target supports only the `default` Runtime.
The component catalog returns templates, port contracts, reuse flags and the
graph size limit. Validation and publication accept `target`, `experiment` and
a complete `graph` with `nodes` and `edges`. Validation returns the compiled
node and edge counts and checksum without writing a version.

Send the previously read `checksum` in the optional `expected` field on
publish and rollback. Rollback uses a retained `version` in place of `graph`.
Reload on stale writes. HTTP 422 with a Runtime prewarm error means the
previous graph remains active. See the [editor workflow](experiments.md#edit-a-runtime-graph).

## Experiments and model training

```text
GET  /api/experiments
POST /api/experiments
POST /api/experiments/{ab_id}/actions
GET  /api/experiments/{ab_id}/revisions/{revision}
POST /api/experiments/{ab_id}/preview
GET  /api/experiments/{ab_id}/reports?revision=1
POST /api/experiments/{ab_id}/reports?revision=1
GET  /api/models/features
GET  /api/models/runtime
GET  /api/models/training
POST /api/models/training
```

## Catalog and publication records

```text
GET /api/config
GET /api/catalog/{kind}?resource=default&limit=50
GET /api/runtime/{kind}?resource=default&limit=20
GET /api/runtime/sync
```

| Kind | Resource | Example use |
|---|---|---|
| `graph`, `lifecycle` | Item Runtime name, or `user:default` for user graph history | Graph versions and enable or disable operations |
| `routing`, `plans` | `item` | Routing updates and experiment plan installations |
| `experiment` | AB ID | Revision and action history |
| `workflow`, `dag` | DAG ID | Bundled definition or published settings |
| `algorithm`, `feature` | Workflow/algorithm, `ranking/lr` or `ranking` | Algorithm and feature definitions |
| `model` | `item` or `user` | Training manifests and target activations |
| `recall` | Serving alias | Index activation, switch and rollback |

The first three rows are available in both modes. Other kinds require Cluster.
Catalog queries return version metadata and accept an optional resource filter
and a limit of 1–200. Runtime queries require a resource and return the last
confirmed state, recorded observation, pending operation and 1–100 recent
operation summaries. Use the owning page to refresh an observation. The sync
endpoint polls configured peers or the responding gateway instance.

The optional `X-OpenRec-Actor` and `X-OpenRec-Reason` headers label publication
records. They are caller-supplied audit context. Authenticate users and replace
untrusted headers at the gateway before relying on these labels. Experiment
actions retain the actor and reason from the action body.
