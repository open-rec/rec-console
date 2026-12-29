# Online A/B experiments

[OpenRec Console](../README.md)

**在线AB实验** includes experiment management, audience and traffic rules, Runtime plans
and effect reports. Create an experiment with two enabled Runtime references. Each revision
stores the effective graphs and their checksums. The console serializes registry writes through a local lock in Standalone and a
PostgreSQL advisory lock in Cluster. See [metadata storage](deployment.md#metadata-storage). Use `GET /api/experiments` to check live IDs and
`POST /api/experiments/{ab_id}/reports?revision=1` to recompute a report. Standalone is
diagnostic. Cluster uses the analytics runner and requires explicit approval for scoped promotion.

The Runtime editor reads the currently active graph from `rec-server`, renders its node and
edge topology, and edits each node's enable flag, timeout, and typed `content` JSON independently.
Publishing always assembles and submits one complete graph snapshot. The server validates Java node
classes and DAG structure before atomically switching new requests; the console records the accepted
snapshot for explicit rollback.

## Item graph diversity

The operation preset **排序优先与尾部探索** stages
`BalancedDiversityOperationRule` with a ten-card category window, a soft
limit of two repeats per category, and two exploratory tail slots from up
to 1,000 ranked candidates. Adjust the JSON and review the whole graph before
publishing. The preset only changes the operation node. Ranking artifacts and
recall budgets have their own controls. Use a rec-server build that registers
this rule.
