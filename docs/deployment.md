# Start and configure the console

[OpenRec Console](../README.md)

> The console can change live serving behavior and has no built-in user authentication.
> Keep port `8095` on a trusted network and replace the example `SERVING_GRAPH_TOKEN`
> before using a shared environment.

The FastAPI backend serves the React and TypeScript interface at `/`. Docker builds the
frontend with Node.js 20 and frontend CI uses Node.js 22.
Image builds use PyPI by default. Set `CONSOLE_PIP_INDEX_URL` to use a local
mirror in either Compose deployment. The OpenRec Cluster launcher selects the
Tsinghua mirror with `--local` unless you supply an explicit value.

## Start with Docker Compose

From the `rec-console` directory, choose the command for your deployment. Cluster uses the existing `openrec-bigdata` network.

```shell
docker compose -f docker-compose.cluster.yml up -d --build --wait
```

For standalone mode, start the reduced console after monitoring and rec-server are running:

```shell
docker compose -f docker-compose.standalone.yml up -d --build --wait
```

`OPENREC_MODE=standalone` keeps monitoring, entity diagnostics, and online experiments enabled. Recall
index management, data analysis, Airflow automation, and **排序模型** remain visible as
disabled cluster-only modules. The same capability checks protect their backend APIs. Entity
diagnostics retain the shared online Redis query path through rec-server in both modes.

The UI is exposed on `http://<host>:8095/`, API documentation is under `/docs`, and `/health`
checks the dependencies enabled for the selected mode. Cluster checks Elasticsearch, authenticated
Airflow API access, and rec-server; standalone checks rec-server only. rec-server is checked via
its `/internal/serving-graph` control API, so console health does not prove recommendation readiness. Recommendation
traffic must wait for rec-server `/ready`. Publishing or rolling back a graph invalidates that
route's readiness and triggers verification using configured samples; provide representative
samples for any newly served target/experiment. This also applies to graph changes made here.
This management port is reachable from the host network; keep it on a trusted network in both modes.

Cluster Compose mounts the Airflow Simple Auth password file read-only, a persistent console
history volume, and the shared `openrec-dag-config` publication volume. Item and User daily DAGs
have separate configuration histories. Supported fields include cron schedule, ordered algorithm
pipeline, default revision, index retention, retry count, and retry delay. Airflow remains the
execution and run-state source of truth.

`SERVING_GRAPH_TOKEN` must have the same value in rec-console and rec-server. The Compose defaults
are intended only for the example environment; override the value for a shared deployment.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `OPENREC_MODE` | `cluster` | Enable `cluster` or reduced `standalone` capabilities |
| `REC_SERVER_URL` | `http://rec-server:13579` | Entity diagnostics and Serving Graph API |
| `SERVING_GRAPH_TOKEN` | example value | Shared token for graph-management calls |
| `ES_HOST`, `ES_USER`, `ES_PASSWORD` | example Elasticsearch service | Entity search in both modes and Cluster recall releases |
| `ES_VERIFY_CERTS` | `false` | Verify Elasticsearch TLS certificates |
| `AIRFLOW_URL`, `AIRFLOW_USERNAME` | example Airflow service, `admin` | Airflow public API |
| `AIRFLOW_PASSWORD`, `AIRFLOW_PASSWORD_FILE` | unset | Airflow Simple Auth credential source |
| `RANK_ENGINE_URL` | `http://rank-engine:8123` | Model activation and rollback |
| `OPENREC_METADATA_URL` | Set by Compose | SQLite or shared PostgreSQL storage |
| `OPENREC_FACT_REPLICAS` | unset | Comma-separated rec-server addresses for per-replica checks |
| `REC_ALGORITHM_URL` | `http://rec-algorithm-runner:8090` | Feature catalog, validation and analytics |
| `REC_CONSOLE_DATA_DIR` | `/var/lib/rec-console` | Shared graph/DAG/model history and recall/model publication locks |
| `REC_CONSOLE_DATA` | unset | Legacy fallback when `REC_CONSOLE_DATA_DIR` is unset or empty |
| `ANALYTICS_CACHE_SECONDS` | `300` | Business-query cache lifetime |
| `GRAFANA_URL` | `http://grafana:3000` | Embedded monitoring endpoint |

Compose files define the remaining artifact and DAG-publication paths. Do not enable certificate
verification until the configured CA is available inside the container.

## State and concurrent changes

All state stores resolve their directory in this order: explicit constructor override, nonempty
`REC_CONSOLE_DATA_DIR`, nonempty legacy `REC_CONSOLE_DATA`, then `/var/lib/rec-console`.
If both environment variables are set, `REC_CONSOLE_DATA_DIR` wins for every store. When upgrading
a deployment that used separate directories, consolidate retained histories into the chosen
directory while the console is stopped; changing the variable does not move existing files.
Mount persistent storage at the selected path in every worker.

SQLite uses file locks on the local volume. PostgreSQL uses advisory locks
across workers. Graph, routing and A/B mutations share one lock. Model locks
follow the target, recall locks follow the alias and DAG locks follow the workflow.
A lock can span a service call. SQL transactions cover only local database changes.

## Metadata storage

Compose sets `OPENREC_METADATA_URL=sqlite` for Standalone. The database lives at
`REC_CONSOLE_DATA_DIR/metadata.sqlite` in the persistent console volume. Cluster uses
`postgresql://postgresql:5432/openrec` with `PGUSER` and `PGPASSWORD` supplied by the
distribution. Configure these values before startup. The image includes the PostgreSQL
driver. A bare process with no URL keeps the legacy file backend.

### Upgrade from JSON or the previous SQL store

1. Stop all old writers and take a consistent backup of the database, console
   volume, model artifacts and shared DAG configuration. Use the same persistent
   mounts and database credentials as the deployment.
2. From the new image run `python -m rec_console.manage migrate` once, or let
   the first connection initialize the schema. The migration runs in a locked
   transaction. A malformed record stops migration and fails readiness. Repair
   the source and retry. No remote release is triggered.
3. For a fresh store, migration imports graphs, experiments, models and both daily
   DAG histories. For an existing SQL store the prior `openrec_documents` registry
   takes precedence over stale files. DAG history still comes from the volume.
   Older scene-specific model pointers remain under `legacy_model`. They cannot
   replace global item or user activations.
4. Check `/ready`, outstanding operations and actual versions in the console.
   Repeated startup skips the completed migration. Old files and documents stay
   available as upgrade inputs. Later writes go to the structured tables.
   To downgrade, stop writers and restore the matching backup set first.

### Recover an interrupted publication

Refresh the relevant page to recheck the remote state. A matching version can
finish confirmation without another publish. For a pending DAG the console can
safely repeat the atomic file replacement. Confirm Airflow has parsed the file
before relying on the new schedule. The console never changes remote state just
because a runtime observation differs from its last confirmed record.

For a SQL deployment inspect unresolved operations from the console environment.

```shell
python -m rec_console.manage pending
```

If a write was definitively **never applied**, stop all console writers, check
the owner and its replicas, and rule out an in-flight update. Only then close
the specific pending ID using an offline process with the same database settings.

```shell
python -m rec_console.manage reject "$OPERATION_ID" --verified-unapplied \
  --actor "$OPERATOR" --reason "Checked all replicas after the request finished"
```

The command keeps the original attribution and adds a resolution record.
It cannot undo a remote change or change the last confirmed version. Keep
ambiguous operations pending until the outcome is known. A process running
without a metadata URL uses legacy JSON storage and lacks the SQL audit log
and offline commands.

Use `/ready` for frequent HTTP checks against each replica and `/health` for dependency
diagnostics. In Cluster set `OPENREC_FACT_REPLICAS` to the comma-separated URLs of all
rec-server processes. A missing replica or unacknowledged fact prevents promotion.
