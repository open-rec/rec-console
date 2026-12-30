import { useState } from "react";
import { Field, NumberField } from "../shared/Controls";
import type { GraphNode } from "./graph";
import { component, connections, initialChannel, type Component, type NewChannel, type Port } from "./topology";
import type { GraphController } from "./useServingGraph";

const labels: Record<string, string> = {
  trigger: "请求触发",
  "user-feature": "用户特征",
  filter: "曝光过滤",
  black: "黑名单",
  new: "新品召回",
  hot: "热门召回",
  i2i: "物品相似召回",
  u2i: "用户偏好召回",
  u2u: "相似用户召回",
  embedding: "向量召回",
  "query-embedding": "查询向量召回",
  search: "全文检索",
  combine: "候选合并",
  rank: "模型排序",
  operation: "运营策略",
  collector: "结果收集",
};
function label(spec: Component) {
  return labels[spec.type.split(".")[1]] ?? spec.type;
}

type Form = { source: GraphNode; copy: boolean; input: NewChannel };

export function ComponentLibrary({
  graph,
  catalog,
  node,
  busy,
  selectNode,
  addNode,
  removeNode,
  error,
}: GraphController) {
  const [form, setForm] = useState<Form>();
  const [group, setGroup] = useState("recall");
  if (!catalog || !graph) return null;
  const current = node && component(catalog, node);
  const reusable = catalog.components.filter((c) => c.reusable);
  const singletons = catalog.components.filter((c) => !c.reusable);
  const items = group === "recall" ? reusable : singletons;
  const open = (source: GraphNode, copy: boolean) => setForm({ source, copy, input: initialChannel(graph, source) });
  const patch = (fields: Partial<NewChannel>) =>
    setForm((prev) => prev && { ...prev, input: { ...prev.input, ...fields } });
  const rank = graph.nodes.find((n) => n.name === "rank")?.content as { scoreStrategy?: { channels?: unknown[] } };
  const op = graph.nodes.find((n) => n.name === "operation")?.content as { channelRatios?: object };
  return (
    <section className="panel dag-library" aria-label="节点组件库">
      <div className="panel-title">
        <span>节点组件库</span>
        <div className="dag-switch">
          <button aria-pressed={group === "recall"} onClick={() => setGroup("recall")}>
            召回组件 · {reusable.length}
          </button>
          <button aria-pressed={group === "core"} onClick={() => setGroup("core")}>
            固定组件 · {singletons.length}
          </button>
        </div>
      </div>
      <div className={`dag-tiles ${group}`}>
        {items.map((c) => {
          const instances = graph.nodes.filter((n) => n.clazz === c.template.clazz);
          return (
            <button
              key={c.type}
              className="dag-tile"
              title={c.reusable ? "添加新实例" : "定位已有节点"}
              disabled={busy || (!c.reusable && !instances.length)}
              onClick={() => (c.reusable ? open(c.template, false) : selectNode(instances[0].name))}
            >
              <span>
                {label(c)} <i>{c.reusable ? "+" : "↗"}</i>
              </span>
              <code>{c.type}</code>
              <small>{c.reusable ? instances.length + " 个实例" : "单实例"}</small>
            </button>
          );
        })}
      </div>
      <div className="dag-selection">
        <span>
          已选 <b>{node?.name}</b> · {current ? label(current) : "兼容节点"}
        </span>
        {current?.reusable && node ? (
          <>
            <button className="dag-action" disabled={busy} onClick={() => open(node, true)}>
              复制节点
            </button>
            <button
              className="dag-action danger"
              disabled={busy}
              onClick={() => {
                setForm(undefined);
                void removeNode();
              }}
            >
              移除节点
            </button>
          </>
        ) : (
          <small>固定节点不可重复添加或删除</small>
        )}
      </div>
      {form && (
        <form
          className="dag-create"
          onSubmit={(e) => {
            e.preventDefault();
            if (addNode(form.source, form.input, form.copy)) setForm(undefined);
          }}
        >
          <strong>
            {form.copy ? "复制" : "添加"} · {form.source.name}
          </strong>
          <div className="dag-fields">
            <Field label="节点名称">
              <input
                required
                value={form.input.name}
                maxLength={64}
                onChange={(e) =>
                  patch({
                    name: e.target.value,
                    ...(form.input.name === form.input.channel ? { channel: e.target.value } : {}),
                  })
                }
              />
            </Field>
            <Field label="召回通道">
              <input required value={form.input.channel} onChange={(e) => patch({ channel: e.target.value })} />
            </Field>
            <Field label="ES 召回表">
              <input required value={form.input.table} onChange={(e) => patch({ table: e.target.value })} />
            </Field>
            {!!rank?.scoreStrategy?.channels?.length && (
              <NumberField
                label="融合权重"
                value={form.input.weight}
                min={0}
                step="any"
                onChange={(weight) => patch({ weight })}
              />
            )}
            {!!Object.keys(op?.channelRatios ?? {}).length && (
              <NumberField
                label="运营配额权重"
                value={form.input.ratio}
                min={0}
                step="any"
                onChange={(ratio) => patch({ ratio })}
              />
            )}
          </div>
          <div className="dag-row actions">
            <small>自动连接兼容端口并同步通道引用。请先确认 ES 表已发布。</small>
            <button type="button" className="dag-action" onClick={() => setForm(undefined)}>
              取消
            </button>
            <button className="primary" type="submit" disabled={busy}>
              加入草稿
            </button>
          </div>
          {error && (
            <div role="alert" className="dag-error">
              {error}
            </div>
          )}
        </form>
      )}
    </section>
  );
}

function Ports({ title, ports, node }: { title: string; ports: Port[]; node: GraphNode }) {
  const channel = (node.content as { recallType?: string } | null)?.recallType;
  return (
    <div>
      <b>{title}</b>
      {ports.length === 0 && <small>{title === "输入" ? "入口节点" : "返回推荐结果"}</small>}
      {ports.map((p) => (
        <div key={p.name} title={p.type} className="dag-port">
          <code>{channel && p.name === "recall:*" ? "recall:" + channel : p.name}</code>
          <small>
            {p.type.replaceAll(/(?:\w+\.)+/g, "")}
            {title === "输入" && (p.required ? " · 必需" : p.connected ? " · 必须连通" : " · 可选")}
          </small>
        </div>
      ))}
    </div>
  );
}

export function PortEditor({ graph, catalog, node, busy, toggleEdge }: GraphController) {
  if (!graph || !catalog || !node) return null;
  const spec = component(catalog, node);
  if (!spec) return <div className="dag-hint">历史兼容节点保留原有依赖。</div>;
  const options = connections(graph, catalog, node);
  return (
    <section className="panel dag-ports" aria-label="端口与依赖">
      <div className="panel-title">
        <span>端口与依赖</span>
        <code>{node.name}</code>
      </div>
      <div className="dag-io">
        <Ports title="输入" ports={spec.inputs} node={node} />
        <Ports title="输出" ports={spec.outputs} node={node} />
      </div>
      <div className="dag-links">
        <small>仅显示名称与类型匹配的端口。必需输入可以由上游间接提供。</small>
        {options.map(({ edge, existing, reason }) => (
          <div className="dag-row" key={JSON.stringify(edge)}>
            <code>
              {edge.from} → {edge.to}
            </code>
            {reason ? (
              <small title={reason}>已锁定 · {reason}</small>
            ) : (
              <button className="dag-action" disabled={busy} onClick={() => toggleEdge(edge, existing)}>
                {existing ? "断开" : "连接"}
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
