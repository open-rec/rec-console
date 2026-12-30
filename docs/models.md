# Ranking models

[OpenRec Console](../README.md)

## Global features and model lifecycle (cluster)

**排序模型** contains global feature, offline training and online deployment tabs.
The catalog shows declared implementation capabilities; it does not claim that all
entities have fresh data. Training selects supported source-user and candidate
features, then submits `openrec_rank_model` with parameters and an evaluation gate.
The default `global` training scope includes all scenes. Item and user ranking each
have one active global model, independent of the training scope.

Under **在线部署**, check the loaded path against the last publication, especially
after restarting with bootstrap models. Filter by model type, scene or revision.
Select two versions of the same target to compare AUC, validation sample counts,
feature sets and input dimensions. Check the validation cohorts before interpreting
differences. Comparing versions does not deploy a model.

Deployment selects a retained immutable version; feature selection cannot be edited
at publication. The page distinguishes the console's publication record from the
rank-engine's actual loaded model. Rollback loads another retained version with its
original encoders. New feature/model implementations and backfills remain manual
engineering work outside the UI.

Upgrade the algorithm package, rank-engine, console and training DAG together.
Existing per-scene publication records are superseded by one record per target;
re-publish the intended version after upgrade. Existing artifact directories and
rank-engine restart state are preserved. Standalone does not enable these pages.

## Activation and rollback

The **排序模型** module can submit LR, FM, or LightGBM training through `openrec_rank_model`, then lists
evaluated immutable releases and their model type, AUC, sample count, feature dimension, and gate
result. The DAG only retains releases that pass the gate; publication is a separate action.
The console reads the manifest, checkpoint and fitted encoder from the release volume.
File, SQLite and PostgreSQL metadata stores track activation intents and history.
Before requesting a load the console records an intent with both artifact digests.
It verifies the target and path via `GET /model/current/{target}`. Managed deployments
also confirm the artifact digests and the revision returned by a successful load.
A timeout, interrupted write or unconfirmed commit (1008) leaves a pending intent.
Refresh the deployment view to reconcile it. Further loads for that target
remain blocked while the original operation is unresolved. If the owner never
applied the change, follow [publication recovery](deployment.md#recover-an-interrupted-publication).
The deployment view shows the responding ranker’s current and desired revision
alongside recent publication records.

Default rollback uses the previous distinct successful activation retained for the target.
Use scene `global` to include all training scenes. The deployment view shows the exact
scene/version for confirmation. Use explicit deployment to select a newly trained release.

New releases also expose the model-specific Feature Set, catalog version, fitted input dimension,
and FeatureSpace SHA-256. Publish and rollback validate the sidecar checksum, declared model type,
and dimension before activation. Rank-engine uses the fitted sidecar stored with the release and
checks its selected feature definitions against the catalog packaged in rec-algorithm. It does
not query a live catalog service or refit encoders during deployment.

## Offline training service boundary

Feature catalog and selection validation use `REC_ALGORITHM_URL` (`/features`
and `/features/validate`). Training submission triggers Airflow, whose Spark job
in rec-algorithm prepares samples, trains and evaluates the model. Rank-engine
is not required for catalog access, training submission or training completion.
`RANK_ENGINE_URL` is used only for online runtime, activation and rollback.
Deploy the updated console with the companion algorithm runner and rank-engine;
the old rank-engine training/catalog endpoints have been removed. Registering a
training result never changes the active online model.

## Feature selection

The feature center lists all five encoder roles (user, candidate, session,
context, interaction). Training uses the runner's `training_models` capabilities,
which are narrower than its `models` declarations when a producer or Spark sample
export is not connected. Source user and candidate selections are required;
optional roles are displayed, copied and validated without dropping their
metadata. A copied release with unavailable features cannot be resubmitted.
Current cluster training permits timestamp-derived UTC calendar context but not
session/interaction samples or unlogged request attributes. The runner rejects
such selections before scheduling a Spark job.
