import { Notice, PageHeader, RefreshButton } from "../shared/Page";
import { ExperimentPanel } from "./ExperimentPanel";
import { GraphCanvas } from "./GraphCanvas";
import { NodeEditor } from "./NodeEditor";
import { useServingGraph } from "./useServingGraph";

export default function ServingGraphPage() {
  const control = useServingGraph();
  const { snapshot, graph, experiment, busy, error, message, refresh, publish, rollback } = control;
  const { history = [], version, checksum } = snapshot ?? {};
  return (
    <main>
      <PageHeader
        eyebrow="ONLINE STRATEGY"
        title="Serving Graph"
        subtitle="图形化编辑在线策略，完整校验后原子发布到 rec-server"
      >
        <RefreshButton disabled={busy} onClick={refresh}>
          重新读取运行图
        </RefreshButton>
      </PageHeader>
      <Notice error={error} message={message} />
      <section className="graph-status">
        <div>
          <span>ACTIVE VERSION</span>
          <strong>{version || "classpath-default"}</strong>
        </div>
        <div>
          <span>CHECKSUM</span>
          <code>{checksum?.slice(0, 16) || "—"}</code>
        </div>
        <div>
          <span>NODES / EDGES</span>
          <strong>
            {graph?.nodes.length || 0} / {graph?.edges.length || 0}
          </strong>
        </div>
      </section>

      <ExperimentPanel {...control} />
      <section className="serving-layout">
        <GraphCanvas {...control} />
        <NodeEditor {...control} />
      </section>
      <section className="panel graph-release">
        <div className="panel-title">
          <span>实验发布与回滚</span>
          <button className="primary" disabled={!graph || busy} onClick={() => void publish()}>
            {busy ? "处理中…" : `发布实验 ${experiment}`}
          </button>
        </div>
        <div className="history-list">
          {history.length === 0 && <div className="empty">首次发布后将在此保留版本</div>}
          {history.map((item) => (
            <div key={item.version}>
              <code>{item.version}</code>
              <span>{item.published_at ? new Date(item.published_at).toLocaleString() : "—"}</span>
              <button disabled={busy || item.version === version} onClick={() => void rollback(item.version)}>
                {item.version === version ? "当前版本" : "回滚至此"}
              </button>
            </div>
          ))}
        </div>
      </section>
      <footer>OpenRec Console · rec-server receives only validated full graph snapshots</footer>
    </main>
  );
}
