import { t } from "../i18n";
import { useState } from "react";
import { PublicationHistory, VersionDiff } from "../shared/PublicationHistory";
import { ReplicaStatus } from "./ReplicaStatus";
import type { ServingGraph } from "./graph";
import { Notice, RefreshButton } from "../shared/Page";
import { ExperimentPanel } from "./ExperimentPanel";
import { GraphCanvas } from "./GraphCanvas";
import { NodeEditor } from "./NodeEditor";
import { useServingGraph } from "./useServingGraph";

import { ComponentLibrary, PortEditor } from "./ComponentLibrary";
import type { Target } from "./topology";
import "./topology.css";

export default function ServingGraphPage() {
  const [target, setTarget] = useState<Target>("item");
  return <GraphWorkspace key={target} target={target} setTarget={setTarget} />;
}

function GraphWorkspace({ target, setTarget }: { target: Target; setTarget: (target: Target) => void }) {
  const [compare, setCompare] = useState("");
  const control = useServingGraph(target);
  const { snapshot, graph, experiment, busy, error, message, refresh, publish, rollback } = control;
  const { history = [], version, checksum } = snapshot ?? {};
  const pending = snapshot?.publication?.status === "PENDING";
  const { baseline } = control;
  const selected = history.find((item) => item.version === compare)?.graph;
  const fields = (g: ServingGraph) => ({
    nodes: Object.fromEntries(g.nodes.map((node) => [node.name, node])),
    edges: g.edges,
  });
  return (
    <div className="runtime-editor">
      <div className="actions">
        <strong>Serving Graph</strong>
        <div className="dag-switch" role="group" aria-label={t("推荐目标")}>
          {(["item", "user"] as const).map((choice) => (
            <button key={choice} disabled={busy} aria-pressed={choice === target} onClick={() => setTarget(choice)}>
              {choice === "item" ? t("物品推荐") : t("用户推荐")}
            </button>
          ))}
        </div>
        <RefreshButton disabled={busy} onClick={refresh}>
          {t("重新读取运行图")}
        </RefreshButton>
      </div>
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

      {!busy && snapshot && <ReplicaStatus />}
      {pending && (
        <div className="ops-warning" role="status">
          {t("版本")} {snapshot?.publication?.desired} {t("待确认。请重新读取运行图，确认前暂停发布和回滚。")}
        </div>
      )}
      {snapshot?.publication?.status === "DRIFT" && (
        <div className="ops-warning" role="status">
          {t("当前运行图与控制台记录不一致，请核对版本及校验值。")}
        </div>
      )}
      {target === "item" ? (
        <ExperimentPanel {...control} />
      ) : (
        <p className="dag-hint">{t("用户推荐独立维护 default 运行图与发布历史。")}</p>
      )}
      {graph && control.catalog && (
        <ComponentLibrary key={`library/${experiment}/${version}/${control.selected}`} {...control} />
      )}
      <section className="serving-layout">
        <div className="dag-column">
          <GraphCanvas {...control} />
          <PortEditor {...control} />
        </div>
        <NodeEditor {...control} />
      </section>
      <section className="panel graph-release">
        <div className="panel-title">
          <span>{t("方案发布与回滚")}</span>
          <button className="dag-action" disabled={!graph || busy} onClick={() => void control.validate()}>
            {t("校验运行图")}
          </button>
          <button className="primary" disabled={!graph || busy || pending} onClick={(event) => void publish(event.currentTarget)}>
            {busy ? t("处理中…") : t("发布方案 {0}", experiment)}
          </button>
        </div>
        <Notice inline error={error} message={message} />
        <div className="history-list">
          {history.length === 0 && <div className="empty">{t("首次发布后将在此保留版本")}</div>}
          {history.map((item) => (
            <div key={item.version}>
              <code>{item.version}</code>
              <span>{item.published_at ? new Date(item.published_at).toLocaleString() : "—"}</span>
              <div className="version-actions">
                {item.version !== version && item.graph && baseline && (
                  <button
                    aria-pressed={compare === item.version}
                    onClick={() => setCompare(compare === item.version ? "" : item.version)}
                  >
                    {compare === item.version ? t("收起差异") : t("对比当前")}
                  </button>
                )}
                <button
                  disabled={busy || pending || item.version === version}
                  onClick={() => void rollback(item.version)}
                >
                  {item.version === version ? t("当前版本") : t("回滚至此")}
                </button>
              </div>
            </div>
          ))}
          {baseline && selected && compare !== version && (
            <div className="version-diff">
              <b>{t("对比版本")} {compare}</b>
              <VersionDiff before={fields(baseline)} after={fields(selected)} />
            </div>
          )}
        </div>
      </section>
      <PublicationHistory
        key={experiment + version}
        kind="graph"
        resource={target === "item" ? experiment : "user:default"}
        label={t("方案发布记录")}
      />
      {target === "item" && <PublicationHistory kind="lifecycle" resource={experiment} label={t("方案启停记录")} />}
      <footer>OpenRec Console · rec-server receives only validated full graph snapshots</footer>
    </div>
  );
}
