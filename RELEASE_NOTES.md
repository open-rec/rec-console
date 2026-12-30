# OpenRec Console v0.2.7

- Build item and user Runtime graphs from the component library supplied by rec-server. Check port types and dependencies before publishing.
- Record catalog definitions and runtime changes in SQLite or PostgreSQL. Expose version history and synchronization state through the management API.
- Separate configuration, storage and domain services. Allow the console image build to select a Python package index.

## Upgrade and rollback

Upgrade rec-server first and back up console metadata. Keep PostgreSQL
credentials aligned across Cluster applications. Verify the component library,
validate an existing graph and review [publication records](https://github.com/open-rec/rec-console/blob/v0.2.7/docs/api.md#catalog-and-publication-records)
after restart.

For rollback, stop publications, restore compatible graphs and use the saved
metadata with the previous console image. Keep the console on a trusted network.
