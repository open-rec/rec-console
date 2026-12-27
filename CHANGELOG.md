# Changelog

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
