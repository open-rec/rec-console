# Online A/B experiments

[OpenRec Console](../README.md)

**在线AB实验** includes experiment management, audience and traffic rules, Runtime plans
and effect reports. Create an experiment with two enabled Runtime references. Each revision
stores the effective graphs and their checksums. The console serializes registry writes through a local lock in Standalone and a
PostgreSQL advisory lock in Cluster. See [metadata storage](deployment.md#metadata-storage). Use `GET /api/experiments` to check live IDs and
`POST /api/experiments/{ab_id}/reports?revision=1` to recompute a report. Standalone is
diagnostic. Cluster uses the analytics runner and requires explicit approval for scoped promotion.

## Edit a Runtime graph

Open **在线AB实验 → Runtime 方案** and choose **物品推荐** or **用户推荐**.
Item experiments can reference different Runtime graphs. User recommendation
has a separate `default` graph and version history. Changing target, switching
Runtime or reloading the graph discards local edits.

### Add a third I2I channel

1. Under **物品推荐**, create a Runtime to copy the current default graph.
   Choose **物品相似召回** in **节点组件库** or select `content_i2i` in the graph
   and click **复制节点**. A copy inherits the source settings and edges.
2. Give the instance a unique name and channel, for example `swing_i2i` and
   `swing`. Use `swing-i2i` as the logical table only if a compatible offline job
   already publishes `openrec-recall-swing-i2i-active`. To try the workflow with
   the example data, keep `content-i2i` and set a smaller `size` on the copy.
3. Set fusion and quota weights where the selected strategies use them.
   **加入草稿** connects the new source to its inputs and to `combine`.
   The editor updates merge order and existing weight and quota lists.
   Renaming or removing a channel also updates random insertion references.
4. Inspect **端口与依赖**. Only compatible ports are offered. A locked link
   explains which dependency would break. Fixed components can be selected
   for configuration. Only recall components support multiple instances.
5. Click **校验运行图** to compile the draft on rec-server. This checks graph
   structure without querying the recall indexes. Review the table and
   candidate budget before publishing. Publishing sends the whole snapshot
   and checks the checksum that the editor loaded.
6. Enable the Runtime and select it as an experiment arm. Installation probes
   the graph with a sample request. For explicit manual routing, use
   `PUT /api/serving-graph/routing` with the intended routes and representative
   sample. Pause an experiment before changing a graph it pins.

Use **对比当前** to inspect both nodes and edges and **回滚至此** to restore a
retained graph. A rejected prewarm leaves the prior graph active. If the
server response is lost, use **重新读取运行图** to reconcile the pending
publication before attempting another write. The replica summary reports
rec-server revisions separately from experiment plan generations.

## Item graph diversity

The operation preset **排序优先与尾部探索** stages
`BalancedDiversityOperationRule` with a ten-card category window, a soft
limit of two repeats per category, and two exploratory tail slots from up
to 1,000 ranked candidates. Adjust the JSON and review the whole graph before
publishing. The preset only changes the operation node. Ranking artifacts and
recall budgets have their own controls. Use a rec-server build that registers
this rule.
