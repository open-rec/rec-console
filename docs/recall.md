# Retrieval indexes

[OpenRec Console](../README.md)

For recall releases, the console creates staging indexes, validates document counts and
switches the active aliases atomically. It retains previous versions for rollback.
[rec-server](https://github.com/open-rec/rec-server) reads the active aliases. Item and user
search have separate BM25 indexes with a `text` mapping and the aliases
`openrec-recall-item-search-active` and `openrec-recall-user-search-active`.

In Cluster mode, select Hot or New in **召回索引** and enter a scene for an
online preview. The console calls the protected rec-server reader with its
server-side token. The browser receives ordered candidates without triggering
ranking or exposure. New includes live changes from data-processor. Published
document counts describe only the offline snapshot. The live index never
appears as a release or rollback target. The listing includes the serving alias,
the rollback target ordered by last activation, and the expected count when recorded.
The confirmation dialog names the destination and shows the change in document count.
A failure in one channel leaves other channels available.

## Rollback and retention

Recall rollback and manual switching accept only indexes with a successful publication marker
(`{active-alias}-published`). This marker is committed atomically with the serving alias in
Elasticsearch. Published indexes are write-blocked and their validated document count is stored in
mapping `_meta.openrec_release`; rollback checks that count again. Retention protects the prior
active release and never treats staging indexes as release history. Failed/abandoned staging
indexes are kept for inspection and can be rebuilt using `prepare` with the same revision.
The UI labels unpublished indexes as STAGING and disables switching to them.

On upgrade, the current legacy active index is validated and retained during the next successful
activation. Older unmarked indexes are not automatically trusted: activate them explicitly with
an independently verified `expected_documents` count before using them as rollback targets.
Published inactive versions are immutable; use a new revision to rebuild them.

## Title vectors

Title-vector releases use serving table `query-title-emb` and the global alias
`query-title-emb-index`; the physical release follows
`openrec-recall-query-title-emb-YYYYMMDD-rNNN`. Prepare, activate, rollback and retention
use the same control-plane APIs as other recall tables. `EMBEDDING_MODEL` and
`EMBEDDING_DIMENSIONS` must match the offline runner and online query encoder.
The daily item DAG excludes `query_title_emb` by default to avoid GPU/vLLM dependencies
in CI. GPU deployments can explicitly add it; existing published configs
must add it explicitly. The release UI also lists all three user-similarity tables.

## Release history

The index page shows the last 20 operations for the selected serving alias.
The SQL history survives index cleanup. Only retained Elasticsearch releases
can be switched back online. If a switch times out, refresh to check the alias
before attempting another change. See [publication recovery](deployment.md#recover-an-interrupted-publication).
