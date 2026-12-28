# OpenRec Console

[![CI](https://github.com/open-rec/rec-console/actions/workflows/ci.yml/badge.svg)](https://github.com/open-rec/rec-console/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20-5FA04E?logo=nodedotjs&logoColor=white)
![FastAPI](https://img.shields.io/badge/backend-FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/frontend-React-61DAFB?logo=react&logoColor=black)

Inspect recommendations, look up users and items, and edit the serving graph in the
OpenRec console. Cluster mode also lets you schedule Airflow jobs, explore analytics,
publish retrieval indexes and roll back ranking models.

[OpenRec quick start](https://github.com/open-rec/openrec#quick-start) · [Configuration](#configuration) · [Development](#development-and-test) · [v0.2.4 release notes](RELEASE_NOTES.md) · [Changelog](CHANGELOG.md) · [Ask a question](https://github.com/open-rec/openrec/discussions/categories/q-a)

> The console can change live serving behavior and has no built-in user authentication.
> Keep port `8095` on a trusted network and replace the example `SERVING_GRAPH_TOKEN`
> before using a shared environment.

![OpenRec serving graph editor](https://raw.githubusercontent.com/open-rec/.github/master/profile/images/ab_console.png)

The FastAPI backend serves the React and TypeScript interface at `/`. Docker builds the
frontend with Node.js 20 and frontend CI uses Node.js 22.

For recall releases, the console creates staging indexes, validates document counts and
switches the active aliases atomically. It retains previous versions for rollback.
[rec-server](https://github.com/open-rec/rec-server) reads the active aliases. Item and user
search have separate BM25 indexes with a `text` mapping and the aliases
`openrec-recall-item-search-active` and `openrec-recall-user-search-active`.

In Cluster mode, select Hot or New in **召回索引** and enter a scene for an
online preview. The console calls the protected rec-server reader with its
server-side token. The browser receives ordered candidates without triggering
ranking or exposure. New includes live changes from data-processor. Published
document counts describe only the offline snapshot. The live index never
appears as a release or rollback target.

The Serving Graph module reads the currently active graph from `rec-server`, renders its node and
edge topology, and edits each node's enable flag, timeout, and typed `content` JSON independently.
Publishing always assembles and submits one complete graph snapshot. The server validates Java node
classes and DAG structure before atomically switching new requests; the console records the accepted
snapshot for explicit rollback.

**Airflow 自动化** groups workflows by daily recall, model training, rollback and cluster maintenance.
DAGs without a built-in category appear under **其他任务**. Select a workflow to inspect dependencies,
run history, task attempts and logs, or to pause, enable and trigger it. An empty trigger uses the
DAG defaults. Supply a JSON object under **运行参数** to override individual run parameters.

For daily item or user recall, select **每日召回 → 物品召回 / 用户召回 → 调度配置** to edit the
algorithm order, schedule, default revision, retention and retries. Each DAG has its own publication
history and rollback. The editors remain available if Airflow is unreachable. A saved configuration
with a pending reparse takes effect when Airflow next parses its read-only template.

The console uses Airflow 3's authenticated public REST API. The existing `airflow` and `dag`
capabilities still guard execution and configuration endpoints respectively.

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
GET  /api/entities/items/{item_id}
GET  /api/entities/events?user_id=...&scene=...&event_type=...
```

Build and run the complete console on the `openrec-bigdata` network:

```shell
docker compose -f docker-compose.cluster.yml up -d --build --wait
```

For standalone mode, start the reduced console after monitoring and rec-server are running:

```shell
docker compose -f docker-compose.standalone.yml up -d --build --wait
```

`OPENREC_MODE=standalone` keeps monitoring, entity diagnostics, and Serving Graph enabled. Recall
index management, data analysis, Airflow automation, and Rank Model remain visible as
disabled cluster-only modules. The same capability checks protect their backend APIs. Entity
diagnostics retain the shared online Redis query path through rec-server in both modes.

The UI is exposed on `http://<host>:8095/`, API documentation is under `/docs`, and `/health`
checks the dependencies enabled for the selected mode. Cluster checks Elasticsearch, authenticated
Airflow API access, and rec-server; standalone checks rec-server only. rec-server is checked via
its `/internal/serving-graph` control API, so console health does not prove recommendation readiness. Recommendation
traffic must wait for rec-server `/ready`. Publishing or rolling back a graph invalidates that
route's readiness and triggers verification using configured samples; provide representative
samples for any newly served target/experiment. This also applies to graph changes made here.
This management port is reachable from the host network; the warning above applies to both modes.

Cluster Compose mounts the Airflow Simple Auth password file read-only, a persistent console
history volume, and the shared `openrec-dag-config` publication volume. Item and User daily DAGs
have separate configuration histories. Supported fields include cron schedule, ordered algorithm
pipeline, default revision, index retention, retry count, and retry delay. Airflow remains the
execution and run-state source of truth.

`SERVING_GRAPH_TOKEN` must have the same value in rec-console and rec-server. The Compose defaults
are intended only for the example environment; override the value for a shared deployment.

The Rank Model module can submit LR, FM, or LightGBM training through `openrec_rank_model`, then lists
evaluated immutable releases and their model type, AUC, sample count, feature dimension, and gate
result. The DAG only retains releases that pass the gate; publication is a separate action.
The console records an activation intent before requesting a load. It checks the path and
target via `GET /model/current/{target}` before recording success. A timeout or interrupted
write leaves a pending intent. Refresh the deployment view to reconcile it. If the model
was never loaded, retry the same release after restoring connectivity. Other activations
remain blocked until the pending operation is resolved.

Default rollback uses the previous distinct successful activation retained for the target.
Use scene `global` to include all training scenes. The deployment view shows the exact
scene/version for confirmation. Use explicit deployment to select a newly trained release.

New releases also expose the model-specific Feature Set, catalog version, fitted input dimension,
and FeatureSpace SHA-256. Publish and rollback validate the sidecar checksum, declared model type,
and dimension before activation. Rank-engine uses the fitted sidecar stored with the release and
checks its selected feature definitions against the catalog packaged in rec-algorithm. It does
not query a live catalog service or refit encoders during deployment.

The Data Analysis module submits a four-core Spark aggregation over the selected Hive event
partitions and caches identical queries for five minutes. It reports PV/UV CTR, PV/UV CVR, active
items, GMV, their underlying counts, and a daily trend. GMV requires `buy.extFields.quantity` and
`buy.extFields.price`; malformed or missing values contribute zero and are excluded from the
displayed valid-GMV-order count. Date ranges are limited to 366 days.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `OPENREC_MODE` | `cluster` | Enable `cluster` or reduced `standalone` capabilities |
| `REC_SERVER_URL` | `http://rec-server:13579` | Entity diagnostics and Serving Graph API |
| `SERVING_GRAPH_TOKEN` | example value | Shared token for graph-management calls |
| `ES_HOST`, `ES_USER`, `ES_PASSWORD` | example Elasticsearch service | Recall release store |
| `ES_VERIFY_CERTS` | `false` | Verify Elasticsearch TLS certificates |
| `AIRFLOW_URL`, `AIRFLOW_USERNAME` | example Airflow service, `admin` | Airflow public API |
| `AIRFLOW_PASSWORD`, `AIRFLOW_PASSWORD_FILE` | unset | Airflow Simple Auth credential source |
| `RANK_ENGINE_URL` | `http://rank-engine:8123` | Model activation and rollback |
| `REC_CONSOLE_DATA_DIR` | `/var/lib/rec-console` | Shared graph/DAG/model history and recall/model publication locks |
| `REC_CONSOLE_DATA` | unset | Legacy fallback when `REC_CONSOLE_DATA_DIR` is unset or empty |
| `ANALYTICS_CACHE_SECONDS` | `300` | Business-query cache lifetime |
| `GRAFANA_URL` | `http://grafana:3000` | Embedded monitoring endpoint |

Compose files define the remaining artifact and DAG-publication paths. Do not enable certificate
verification until the configured CA is available inside the container.

## Backend layout

`rec_console/main.py` assembles the FastAPI application, registers routers and
middleware, and mounts the frontend. The `rec_console.main:app` entry point remains
unchanged.

```text
rec_console/
├── main.py
├── module/
│   ├── recall/       # Recall index preparation, activation and rollback
│   ├── entities/     # Online entity diagnostics
│   ├── serving/      # Serving graphs, routing and experiments
│   ├── monitor/      # Dependency health and Grafana proxy
│   ├── analytics/    # Business analytics queries
│   ├── airflow/      # Versioned DAG configuration, execution, task state and logs
│   └── model/        # Features, training and model releases
├── config/           # Settings, capabilities, middleware and shared config schemas
└── infrastructure/   # HTTP transport, Airflow client and publication lock
```

Each business module owns its `router.py` and, where needed, `schemas.py`.
Implementation files follow the module's responsibilities: small modules use a
client or service, while model management separates training from releases.
The Airflow module owns `dag_config.py` and both sets of HTTP routes. Monitoring
uses module services for dependency checks. Shared packages must not import business
modules. Add common helpers only when there is an actual shared responsibility.
Tests import implementations from their owning packages.

### Upstream calls

Use `rec_console/infrastructure/http.py` for upstream HTTP requests. `request_json`
handles encoding, response parsing and transport errors. The business clients
own service paths, authentication and response envelopes. Grafana uses `fetch`
in a worker thread so the proxy can return binary content, the upstream status
and selected response headers. Elasticsearch retains its native client.

| Operation | Socket timeout in seconds |
|---|---:|
| rec-server graph, recall preview and entity queries | 5 |
| Airflow token request and API request | 10 and 15 |
| Model metadata and feature validation | 15 |
| rank-engine current model and model activation | 10 and 60 |
| Grafana proxy | 30 |
| Spark business analytics | 7200 |

The JSON APIs report timeouts as HTTP 504. A connection failure, invalid upstream
JSON or an unhandled upstream rejection returns HTTP 502. The console health
check reports missing dependencies as HTTP 503. Feature validation failures
remain HTTP 400, and rank-engine can return diagnostic data when unhealthy.

The client does not automatically retry writes. After a model activation times
out, inspect the pending release and runtime status. The next read reconciles
the intended version with rank-engine. A DAG configuration already saved to disk
remains published if Airflow cannot reparse the file immediately.

## Frontend layout

`frontend/src/main.tsx` mounts React. `App.tsx` registers the seven pages and uses
`GET /api/config` to select the first enabled page. The backend still enforces the
capability checks. Put page logic and page-specific types under `airflow/`, `analytics/`,
`entities/`, `model/`, `monitor/`, `recall/` or `serving/`.

- `shared/api.ts` handles JSON requests, empty responses, network failures and FastAPI
  validation errors. Use `useResource` for reads that should be cancelled on navigation.
- `shared/Page.tsx` provides page headers, refresh buttons and status or error messages.
- In Cluster, `GET /api/config` includes a versioned `catalog` alongside `mode` and
  `features`. The Airflow and recall pages use it for workflow groups, algorithm labels,
  input bounds and managed indexes. Standalone omits the catalog.

The backend bundles `rec_console/config/workflows.json` for independent builds. To
change this file, edit `cluster/airflow/dags/openrec_workflows/catalog.json` in the
sibling `openrec` repository, then run `python3 cluster/airflow/publish_catalog.py`
from that repository and include the generated JSON in the console change. The
published settings for each DAG remain separate from the catalog.

### Editing and confirming changes

The Serving Graph page composes `ExperimentPanel`, `GraphCanvas` and `NodeEditor`.
`useServingGraph` coordinates the selected experiment and published snapshot.
`draft.ts` applies node edits, presets and timeout validation. Changes are local
until publication. Switching experiments clears the current snapshot.

The Rank Model page separates the feature catalog, training form, feature
selection, recent runs and online deployment. `useTrainingDraft` keeps selections
by model and target. `useModels` refreshes the run list ten seconds after the
last request completes while training is visible. Opening deployment refreshes
versions and runtime state. Both page modules keep their API paths in `client.ts`.

Use `Field`, `NumberField` and `DataTable` from `shared/Controls.tsx` for forms and
tables. Numeric fields use native validation. Each table has an accessible name
and column headings. `shared/controls.css` supplies focus, error and overflow styles.

Call `useConfirm` before changing an online version, enabling or disabling an
experiment or schedule, deleting an experiment, publishing DAG settings or
discarding a changed DAG configuration. Show the target and the effect in the
dialog. Focus starts on Cancel. Escape and Cancel return to the original control
without issuing a write.

## Development and test

Run backend tests from the repository root; they use fakes and temporary directories rather than a
live cluster:

```shell
python -m pip install -r requirements.txt pytest
python -m pytest -q test
```

Backend application Python files (`rec_console/**/*.py`) use a 79-character
line limit and import ordering defined in `setup.cfg`. Install development tools
and Git hooks once per clone (Python 3.12 or later):

```shell
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-style.txt
make install-hooks
```

Both `pre-commit` and `pre-push` reject application Python changes that fail
isort, autopep8 or pycodestyle checks. Pre-commit checks staged content, including
partially staged files; it does not automatically stage or rewrite changes.
To format the application or check all files manually:

```shell
make format
make lint
```

Review and stage formatting changes before retrying a rejected commit. Hooks use
isolated environments with pinned tool versions. Keep the `.venv` used to install
pre-commit; reinstall hooks if that environment moves. New clones must install
the hooks themselves because Git does not distribute installed hooks.

The CI `Python style` job runs the same checks over all application Python files
on pull requests and pushes to `master` and `release/**`. Configure this check as
required in the remote branch protection/ruleset to block noncompliant merges.
Local hooks can be bypassed; CI reports failures after a push and cannot reject
the push itself. Frontend checks remain in the separate frontend build job.

Build or run the React/TypeScript frontend separately:

```shell
cd frontend
npm ci
npm test
npm run build
npm run dev
```

The production Dockerfile builds the frontend first and serves its static output from the FastAPI
application. CI tests Python 3.12 and builds the frontend with Node.js 22; the runtime build stage
currently uses Node.js 20.


### Global features and model lifecycle (cluster)

Rank Model contains global feature, offline training and online deployment tabs.
The catalog shows declared implementation capabilities; it does not claim that all
entities have fresh data. Training selects supported source-user and candidate
features, then submits `openrec_rank_model` with parameters and an evaluation gate.
The default `global` training scope includes all scenes. Item and user ranking each
have one active global model, independent of the training scope.

Deployment selects a retained immutable version; feature selection cannot be edited
at publication. The page distinguishes the console's publication record from the
rank-engine's actual loaded model. Rollback loads another retained version with its
original encoders. New feature/model implementations and backfills remain manual
engineering work outside the UI.

Upgrade the algorithm package, rank-engine, console and training DAG together.
Existing per-scene publication records are superseded by one record per target;
re-publish the intended version after upgrade. Existing artifact directories and
rank-engine restart state are preserved. Standalone does not enable these pages.

### Offline training service boundary

Feature catalog and selection validation use `REC_ALGORITHM_URL` (`/features`
and `/features/validate`). Training submission triggers Airflow, whose Spark job
in rec-algorithm prepares samples, trains and evaluates the model. Rank-engine
is not required for catalog access, training submission or training completion.
`RANK_ENGINE_URL` is used only for online runtime, activation and rollback.
Deploy the updated console with the companion algorithm runner and rank-engine;
the old rank-engine training/catalog endpoints have been removed. Registering a
training result never changes the active online model.

Recall rollback and manual switching accept only indexes with a successful publication marker
(`{active-alias}-published`). This marker is committed atomically with the serving alias in
Elasticsearch. Published indexes are write-blocked and their validated document count is stored in
mapping `_meta.openrec_release`; rollback checks that count again. Retention protects the prior
active release and never treats staging indexes as release history. Failed/abandoned staging
indexes are kept for inspection and can be rebuilt using `prepare` with the same revision.
The UI labels unpublished indexes as STAGING and disables switching to them.

On upgrade, the current legacy active index is validated and retained during the next successful
activation. Older unmarked indexes are not automatically trusted: activate them explicitly with
an independently verified `expected_documents` count before using them as rollback targets.
Published inactive versions are immutable; use a new revision to rebuild them.

All state stores resolve their directory in this order: explicit constructor override, nonempty
`REC_CONSOLE_DATA_DIR`, nonempty legacy `REC_CONSOLE_DATA`, then `/var/lib/rec-console`.
If both environment variables are set, `REC_CONSOLE_DATA_DIR` wins for every store. When upgrading
a deployment that used separate directories, consolidate retained histories into the chosen
directory while the console is stopped; changing the variable does not move existing files.
Mount persistent storage at the selected path in every worker.

Recall mutations and rank-model publish/rollback operations use file locks in this shared data
directory. All console workers must share this data volume. The model lock
is per target (`item` or `user`) and spans runtime loading and recording the active release;
rollback selects its candidate under the same lock. JSON state uses unique temporary files and
atomic replacement. This serializes concurrent operations; it is not a distributed transaction
with rank-engine, so a process crash or an ambiguous HTTP timeout still requires checking runtime
state before retrying publication.

The optional ES lifecycle regression can be run with `OPENREC_TEST_ES_URL`,
`OPENREC_TEST_ES_USER`, and `OPENREC_TEST_ES_PASSWORD` configured:
`pytest -q test/integration/test_recall_lifecycle.py`. It creates and removes only its unique test
index namespace.


The feature center lists all five encoder roles (user, candidate, session,
context, interaction). Training uses the runner's `training_models` capabilities,
which are narrower than its `models` declarations when a producer or Spark sample
export is not connected. Source user and candidate selections are required;
optional roles are displayed, copied and validated without dropping their
metadata. A copied release with unavailable features cannot be resubmitted.
Current cluster training permits timestamp-derived UTC calendar context but not
session/interaction samples or unlogged request attributes. The runner rejects
such selections before scheduling a Spark job.

Title-vector releases use serving table `query-title-emb` and the global alias
`query-title-emb-index`; the physical release follows
`openrec-recall-query-title-emb-YYYYMMDD-rNNN`. Prepare, activate, rollback and retention
use the same control-plane APIs as other recall tables. `EMBEDDING_MODEL` and
`EMBEDDING_DIMENSIONS` must match the offline runner and online query encoder.
The daily item DAG excludes `query_title_emb` by default to avoid GPU/vLLM dependencies
in CI. GPU deployments can explicitly add it; existing published configs
must add it explicitly. The release UI also lists all three user-similarity tables.

### Item graph diversity

The operation preset **排序优先与尾部探索** stages
`BalancedDiversityOperationRule` with a ten-card category window, a soft
limit of two repeats per category, and two exploratory tail slots from up
to 1,000 ranked candidates. Adjust the JSON and review the whole graph before
publishing. The preset only changes the operation node. Ranking artifacts and
recall budgets have their own controls. Use a rec-server build that registers
this rule.
