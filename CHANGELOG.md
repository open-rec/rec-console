# Changelog

## 0.2.8 — 2026-12-30

- Switch between English and Simplified Chinese across online experiments, graph editing, catalog and model management, Airflow, monitoring and analytics.
- Remember the language in the browser and preserve graph drafts, identifiers and service data when switching languages.
- Support versioned console images and configurable Python and npm package registries during builds.

## 0.2.7 — 2026-12-30

- Build item and user Runtime graphs from the component library supplied by rec-server. Check port types and dependencies before publishing.
- Record catalog definitions and runtime changes in SQLite or PostgreSQL. Expose version history and synchronization state through the management API.
- Separate configuration, storage and domain services. Allow the console image build to select a Python package index.

## 0.2.6 — 2026-12-29

- Store publication history and experiment state in SQLite on Standalone and shared PostgreSQL on Cluster. Serialize concurrent publications and import legacy JSON on first use.
- Expose metadata readiness and show how many servers have applied an experiment plan. Check delivery across all configured outboxes before promotion.

## 0.2.5 — 2026-12-29

- Manage experiments, audiences, traffic and Runtime versions under **在线AB实验**. Compare groups and review saved report batches before promotion.
- Add entity-specific search and improve recall, ranking, analytics and monitoring diagnostics. Persist the console data directory before upgrading.

## 0.2.4 — 2026-12-28

- Manage DAG configuration, schedules, runs and logs under Airflow 自动化.
  Keep both existing URL families and show uncategorized workflows under 其他任务.
- Read the workflow catalog published by the distribution. Preserve separate
  publication histories for the item and user recall pipelines.
- Organize the frontend by page and use a shared API client and request state.

- Split Serving Graph and Rank Model into page components, state hooks and API clients.
  Keep model feature selections scoped to the model and ranking target.
- Reuse form and table controls. Confirm live changes in a keyboard-accessible dialog
  that names the target and explains the impact.
- Centralize upstream HTTP calls and socket timeouts. JSON routes return HTTP 504
  for timeouts and HTTP 502 for other upstream failures. A lost activation response
  leaves the model pending until its runtime state can be reconciled.

## 0.2.3 — 2026-12-28

- Move Grafana network requests and response reads off the event loop so a slow dashboard leaves other console routes responsive.
- Preview the Hot and New boards by scene from the recall index page. The preview uses the authenticated serving reader and leaves exposure history unchanged.
- Keep the live New index out of the release inventory and rollback targets. A published document count describes the offline snapshot. A Cluster preview also includes eligible live items.
- Deploy with the matching rec-server and configure the same serving graph token on both services. Keep that token on the server.

## 0.2.2 — 2026-12-27

- Align the console API and frontend package versions with the distribution. The graph editor, activation history and rollback APIs remain compatible with v0.2.1.
- Use the distribution's platform wrapper to provision the application dashboard and monitoring targets. Rebuild the console image with the matching service versions.

## 0.2.1 — 2026-12-26

- Resolve default model rollback from successful activation history and display the exact scene and version before confirmation.
- Journal model activations and reconcile interrupted writes with rank-engine on refresh. Deploy rank-engine v0.2.1 first.
- Expose `GET /api/recall/sequence-aliases` for scheduled cross-scene validation.
- Update FastAPI and Starlette, and refresh the Vite and source-map-js build dependencies.
  Rebuild the console image to pick up both the Python dependencies and frontend assets.

## 0.2.0 — 2026-10-18

- Refactor control-plane modules and unify console state-directory configuration.
- Align ALS/text-search publication and manage scheduled title embedding releases.
- Keep online query encoding and scheduled title generation opt-in for CPU-only deployments.

## 0.1.0 — 2026-10-05

First coordinated release. See [release notes](https://github.com/open-rec/rec-console/blob/v0.1.0/RELEASE_NOTES.md) for features, compatibility and known limitations.
