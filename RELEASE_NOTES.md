# rec-console v0.2.1

Source release candidate for OpenRec, prepared 2026-12-26.

- Resolve default model rollback from successful activation history and display the exact scene and version before confirmation.
- Journal model activations and reconcile interrupted writes with rank-engine on refresh. Deploy rank-engine v0.2.1 first.
- Expose GET /api/recall/sequence-aliases for scheduled cross-scene validation.

Use the matching commits in the OpenRec distribution manifest. For rollback restore the
compatible v0.2.0 component set and its saved state. See [earlier changes](CHANGELOG.md).
