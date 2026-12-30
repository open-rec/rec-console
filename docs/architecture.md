# Application structure

[OpenRec Console](../README.md)

## Backend layout

`rec_console/main.py` assembles the FastAPI application, registers routers and
middleware, and mounts the frontend. The `rec_console.main:app` entry point remains
unchanged.

```text
rec_console/
├── main.py             # Application assembly and static assets
├── api/                # Router composition, middleware, HTTP errors, shared DTOs
├── config/             # Deployment capabilities, paths and environment settings
├── resources/          # Bundled workflow catalog and versioned SQL
├── infrastructure/
│   ├── client/         # Transport and service-specific clients
│   ├── database/       # SQL connections, transactions, migration and records
│   └── lock/           # Local file locks and PostgreSQL advisory locks
├── module/
│   ├── catalog/        # Workflow, algorithm, feature and artifact snapshots
│   ├── runtime/        # Serving graphs, routing, publication and synchronization
│   ├── experiment/     # A/B revisions, lifecycle, metrics and reports
│   ├── recall/         # Index preparation, validation, activation and rollback
│   ├── model/          # Training, artifact validation and activation history
│   ├── airflow/        # DAG configuration, scheduling, runs and logs
│   ├── entities/       # Entity diagnostics
│   ├── analytics/      # Business analytics
│   └── monitor/        # Readiness, dependency health and Grafana proxy
└── manage.py           # Offline migration and recovery commands
```

A module owns its HTTP routes, input models and business rules. Clients own
upstream paths, credentials, timeouts and response formats. The infrastructure
and configuration packages have no dependency on business modules. Workflow
defaults and available algorithms come from the packaged
[Airflow catalog](airflow.md). The existing seven UI pages use these modules.

### Publication and recovery

| Record | Purpose |
|---|---|
| `console_catalog` | Immutable snapshots keyed by kind, resource, version and digest |
| `console_runtime` | Last confirmed state and the latest recorded observation per resource |
| `console_operations` | Operation ID, actor, reason, version transition, outcome and timestamps |
| `console_experiments` and `console_reports` | Experiment registry by AB ID and report batches by revision |
| `console_schema` and `openrec_documents` | Installed schema version and preserved upgrade inputs |

Catalog registration happens when a source is read or published. Reloading the
same definition is idempotent. A catalog entry alone never activates a resource.
The console stores metadata only. rec-server owns graphs, routes and live plans.
rank-engine owns loaded models. Elasticsearch owns serving aliases. Airflow
reads published DAG files and owns run state. Released model binaries stay on
the artifact volume.

1. Acquire a writer lock and commit a `PENDING` operation. One unresolved
   operation is allowed per resource.
2. Call the owner outside the SQL transaction. A definitive refusal records
   `REJECTED`. An ambiguous result keeps the operation pending.
3. Verify the result with the owner. Commit the version, runtime pointer and
   `CONFIRMED` operation together. A later read can complete an interrupted
   confirmation. Graph snapshots preserve JSON map order for rec-server checksums.

See [storage and recovery](deployment.md#metadata-storage) for upgrade steps.
`/ready` checks the database before the gateway admits traffic.

In replicated Cluster deployments, use the gateway for runtime and model operations.
`OPENREC_FACT_REPLICAS` lists individual server addresses so the report can check
each durable outbox. The experiment catalog also compares the applied plan generation
on these addresses and returns matched, total and unavailable counts in `replicaSync`.
A failed probe or delivery gap requires investigation before
promotion. See the [application recovery guide](https://github.com/open-rec/openrec/blob/master/docs/reliability.md).

### Upstream calls

Use `rec_console/infrastructure/client/http.py` for upstream HTTP requests. `request_json`
handles encoding, response parsing and transport errors. The business clients
own service paths, authentication and response envelopes. Grafana uses `fetch`
in a worker thread so the proxy can return binary content, the upstream status
and selected response headers. Elasticsearch retains its native client.

| Operation | Socket timeout in seconds |
|---|---:|
| rec-server graph, recall preview and entity queries | 5 |
| Graph publication, rollback, routing or plan preparation | 60 |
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

The Runtime tab of `OnlineExperiments` loads the graph and component catalog
from rec-server. `ComponentLibrary` presents templates and copy actions.
`GraphCanvas`, `PortEditor` and `NodeEditor` display the selected instance,
its compatible links and its configuration. `topology.ts` updates the draft
and channel references. `draft.ts` handles node edits, presets and timeouts.
The rec-server compiler checks the complete graph again on publication.

`useServingGraph` keeps the loaded checksum separate from the draft. Item
histories use the Runtime name. User graph history uses `user:default` so that
a rollback cannot select an item snapshot. Only confirmed changes enter history.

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
