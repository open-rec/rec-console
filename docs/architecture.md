# Application structure

[OpenRec Console](../README.md)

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

### Publication and recovery

Standalone stores console metadata in SQLite on its own volume and serializes local
publications with a file lock. The server has a separate runtime snapshot. Cluster
uses PostgreSQL for shared metadata and advisory locking across console processes.
Keep the same database and credentials on every replica. The readiness route
`/ready` checks the metadata backend before the gateway admits traffic.

In replicated Cluster deployments, use the gateway for runtime and model operations.
`OPENREC_FACT_REPLICAS` lists individual server addresses so the report can check
each durable outbox. The experiment catalog also compares the applied plan generation
on these addresses and returns matched, total and unavailable counts in `replicaSync`.
A failed probe or delivery gap requires investigation before
promotion. See the [application recovery guide](https://github.com/open-rec/openrec/blob/master/docs/reliability.md).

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

## Editing and confirming changes

The Runtime tab of `OnlineExperiments` composes `ExperimentPanel`, `GraphCanvas` and `NodeEditor`.
`useServingGraph` coordinates the selected experiment and published snapshot.
`draft.ts` applies node edits, presets and timeout validation. Changes are local
until publication. Switching experiments clears the current snapshot.

The **排序模型** page separates the feature catalog, training form, feature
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
