# rec-console v0.2.6

- Store publication history and experiment state in SQLite on Standalone and shared PostgreSQL on Cluster. Serialize concurrent publications and import legacy JSON on first use.
- Expose metadata readiness and show how many servers have applied an experiment plan. Check delivery across all configured outboxes before promotion.

For deployment and rollback, follow the [OpenRec v0.2.6 release notes](https://github.com/open-rec/openrec/blob/v0.2.6/RELEASE_NOTES.md).
