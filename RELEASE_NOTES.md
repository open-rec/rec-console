# rec-console v0.2.1

Released on 2026-12-26 as part of the OpenRec v0.2.1 source distribution.

- Resolve default model rollback from successful activation history and display the exact scene and version before confirmation.
- Journal model activations and reconcile interrupted writes with rank-engine on refresh. Deploy rank-engine v0.2.1 first.
- Expose `GET /api/recall/sequence-aliases` for scheduled cross-scene validation.
- Update FastAPI and Starlette, and refresh the Vite and source-map-js build dependencies.
  Rebuild the console image to pick up both the Python dependencies and frontend assets.

Use the commits in the [OpenRec v0.2.1 manifest](https://github.com/open-rec/openrec/blob/v0.2.1/release/openrec.json).
To roll back, restore the compatible v0.2.0 component set and its saved state.
See the [changelog](https://github.com/open-rec/rec-console/blob/v0.2.1/CHANGELOG.md).
