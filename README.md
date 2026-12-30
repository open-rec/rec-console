# OpenRec Console

[![CI](https://github.com/open-rec/rec-console/actions/workflows/ci.yml/badge.svg)](https://github.com/open-rec/rec-console/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20-5FA04E?logo=nodedotjs&logoColor=white)
![FastAPI](https://img.shields.io/badge/backend-FastAPI-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/frontend-React-61DAFB?logo=react&logoColor=black)

Inspect live recommendations, manage A/B traffic and follow a request through its
serving graph. In Cluster you can also run Airflow workflows, compare model
versions and roll back a published index or model.

Open the [console](http://127.0.0.1:8095/) after [starting OpenRec](https://github.com/open-rec/openrec#quick-start).
Standalone includes experiments, entity diagnostics and monitoring. Cluster adds
publication, automation, training and business analytics.

The sidebar switches between English and Simplified Chinese. The console follows the browser on your first visit and remembers your preference on this site. Save edits before switching because the current module reloads. Experiment names, IDs, JSON and logs keep their original values.

> The console can change live serving behavior and has no built-in user authentication.
> Keep port `8095` on a trusted network and replace the example `SERVING_GRAPH_TOKEN`
> before using a shared environment.

| Guide | What you can do |
|---|---|
| [Start and configure the console](docs/deployment.md) | Choose a mode, check dependencies, configure tokens and persist state. |
| [Online A/B experiments](docs/experiments.md) | Set traffic rules, edit a Runtime, inspect reports and roll back a graph. |
| [Entity diagnostics](docs/diagnostics.md) | Find users and items by field, then inspect their recent events. |
| [Monitoring and analytics](docs/monitoring.md) | Read the Grafana summary, select a UTC range and export business metrics. |
| [Retrieval indexes](docs/recall.md) | Preview Hot or New, validate releases and switch aliases safely. |
| [Airflow automation](docs/airflow.md) | Schedule recall, inspect dependencies, run jobs and check logs. |
| [Ranking models](docs/models.md) | Select features, train a model, compare releases and reconcile a failed deployment. |
| [Management API](docs/api.md) | Query catalog versions, publication history and replica synchronization. |
| [Storage and recovery](docs/deployment.md#metadata-storage) | Migrate JSON or SQL history and reconcile an interrupted publication. |
| [Application structure](docs/architecture.md) | Find backend modules, upstream clients and shared frontend controls. |
| [Development and test](docs/development.md) | Run the backend, build the UI, check style and test the ES lifecycle. |

[OpenRec quick start](https://github.com/open-rec/openrec#quick-start) · [Release notes](RELEASE_NOTES.md) · [Changelog](CHANGELOG.md) · [Q&A](https://github.com/open-rec/openrec/discussions/categories/q-a)
