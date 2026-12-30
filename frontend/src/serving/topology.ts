import { t } from "../i18n";
import type { GraphEdge, GraphNode, ServingGraph } from "./graph";

export type Target = "item" | "user";
export type Port = { name: string; type: string; connected: boolean; required: boolean };
export type Component = {
  type: string;
  reusable: boolean;
  template: GraphNode;
  inputs: Port[];
  outputs: Port[];
};
export type Catalog = { target: Target; maxNodes: number; components: Component[] };
export type NewChannel = { name: string; channel: string; table: string; weight: number; ratio: number };
type Config = {
  recallType?: string;
  tableName?: string;
  recallTypes?: string[];
  scoreStrategy?: { channels?: { name: string; weight: number }[] };
  channelRatios?: Record<string, number>;
  randomInsertRatios?: Record<string, number>;
};
function config(node?: GraphNode): Config {
  return (node?.content ?? {}) as Config;
}
export function component(catalog: Catalog, node: GraphNode) {
  return catalog.components.find((entry) => entry.template.clazz === node.clazz);
}
function byName(graph: ServingGraph, name: string) {
  return graph.nodes.find((node) => node.name === name);
}
function compatible(output: Port, input: Port) {
  return output.name === input.name && output.type === input.type;
}
function supplies(from: Component, to: Component) {
  return from.outputs.some((output) => to.inputs.some((input) => compatible(output, input)));
}
function ancestors(graph: ServingGraph, name: string) {
  const seen = new Set<string>();
  const queue = [name];
  while (queue.length) {
    const current = queue.pop();
    for (const edge of graph.edges) {
      if (edge.to === current && !seen.has(edge.from)) {
        seen.add(edge.from);
        queue.push(edge.from);
      }
    }
  }
  return seen;
}

export function linkIssue(graph: ServingGraph, catalog: Catalog, edge: GraphEdge, remove: boolean) {
  const from = byName(graph, edge.from);
  const to = byName(graph, edge.to);
  const source = from && component(catalog, from);
  const consumer = to && component(catalog, to);
  if (!source || !consumer || !supplies(source, consumer)) return t("端口不匹配");
  if (!remove) {
    if (edge.from === edge.to || ancestors(graph, edge.from).has(edge.to)) return t("会产生环路");
    if (graph.edges.some((e) => e.from === edge.from && e.to === edge.to)) return t("连线已存在");
    return "";
  }
  const next = { ...graph, edges: graph.edges.filter((e) => e.from !== edge.from || e.to !== edge.to) };
  if (!next.edges.some((e) => e.from === edge.from)) return t("上游节点将失去下游");
  for (const node of graph.nodes) {
    const spec = component(catalog, node);
    if (!spec) continue;
    const upstream = ancestors(next, node.name);
    const outputs = graph.nodes
      .filter((n) => upstream.has(n.name))
      .flatMap((n) => component(catalog, n)?.outputs ?? []);
    for (const input of spec.inputs) {
      if ((input.required || input.connected) && !outputs.some((o) => compatible(o, input)))
        return node.name + t(" 依赖 ") + input.name;
    }
  }
  return "";
}

export function connections(graph: ServingGraph, catalog: Catalog, node: GraphNode) {
  const result: { edge: GraphEdge; existing: boolean; reason: string }[] = [];
  for (const other of graph.nodes) {
    if (other.name === node.name) continue;
    for (const [from, to] of [
      [other, node],
      [node, other],
    ]) {
      const a = component(catalog, from),
        b = component(catalog, to);
      if (!a || !b || !supplies(a, b)) continue;
      const edge = { from: from.name, to: to.name };
      const existing = graph.edges.some((e) => e.from === edge.from && e.to === edge.to);
      result.push({ edge, existing, reason: linkIssue(graph, catalog, edge, existing) });
    }
  }
  return result;
}

export function changeLink(graph: ServingGraph, catalog: Catalog, edge: GraphEdge, remove: boolean) {
  const reason = linkIssue(graph, catalog, edge, remove);
  if (reason) throw new Error(reason);
  const edges = remove ? graph.edges.filter((e) => e.from !== edge.from || e.to !== edge.to) : [...graph.edges, edge];
  return { ...graph, edges };
}

function checkIdentity(graph: ServingGraph, channel: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(channel) || ["__proto__", "constructor", "prototype"].includes(channel))
    throw new Error(t("通道标识仅支持字母、数字、下划线和短横线"));
  if (graph.nodes.some((node) => config(node).recallType === channel)) throw new Error(t("召回通道已存在"));
}

function references(graph: ServingGraph) {
  const combine = config(byName(graph, "combine"));
  const operation = config(byName(graph, "operation"));
  return {
    channels: combine.recallTypes,
    weights: config(byName(graph, "rank")).scoreStrategy?.channels,
    ratios: operation.channelRatios,
  };
}

export function initialChannel(graph: ServingGraph, source: GraphNode): NewChannel {
  const original = config(source).recallType ?? "";
  let name = source.name,
    i = 1;
  while (byName(graph, name) || graph.nodes.some((n) => config(n).recallType === name)) {
    name = source.name.slice(0, 58) + "_" + ++i;
  }
  const { weights, ratios } = references(graph);
  return {
    name,
    channel: name,
    table: config(source).tableName ?? "",
    weight: (Array.isArray(weights) ? weights.find((w) => w?.name === original)?.weight : undefined) ?? 1,
    ratio: ratios?.[original] ?? 0.1,
  };
}

export function addChannel(graph: ServingGraph, catalog: Catalog, source: GraphNode, input: NewChannel, copy: boolean) {
  const spec = component(catalog, source);
  if (!spec?.reusable) throw new Error(t("该组件只允许一个实例"));
  if (graph.nodes.length >= catalog.maxNodes) throw new Error(t("已达到节点数量上限"));
  if (!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(input.name) || byName(graph, input.name))
    throw new Error(t("节点名称重复或格式错误，请用字母开头，最多 64 位"));
  checkIdentity(graph, input.channel);
  if (!/^[a-zA-Z0-9_-]+$/.test(input.table)) throw new Error(t("请输入有效的召回表名"));
  if (![input.weight, input.ratio].every((v) => Number.isFinite(v) && v >= 0)) throw new Error(t("权重必须为非负数"));
  const next = structuredClone(graph);
  const node = structuredClone(source);
  node.name = input.name;
  node.content = { ...config(node), recallType: input.channel, tableName: input.table };
  next.nodes.push(node);
  if (copy) {
    for (const edge of graph.edges) {
      if (edge.to === source.name) next.edges.push({ from: edge.from, to: node.name });
      if (edge.from === source.name) next.edges.push({ from: node.name, to: edge.to });
    }
  } else {
    for (const upstream of graph.nodes) {
      const type = component(catalog, upstream);
      if (type && supplies(type, spec)) next.edges.push({ from: upstream.name, to: node.name });
    }
    next.edges.push({ from: node.name, to: "combine" });
  }
  const { channels, weights, ratios } = references(next);
  if (!channels) throw new Error(t("请先为合并节点配置 recallTypes"));
  channels.push(input.channel);
  if (weights?.length) weights.push({ name: input.channel, weight: input.weight });
  if (ratios && Object.keys(ratios).length) ratios[input.channel] = input.ratio;
  return next;
}

function changeReferences(graph: ServingGraph, old: string, name?: string) {
  const { channels, weights } = references(graph);
  const index = channels?.indexOf(old) ?? -1;
  if (channels && index >= 0) channels.splice(index, 1, ...(name ? [name] : []));
  const i = weights?.findIndex((w) => w.name === old) ?? -1;
  if (weights && i >= 0) {
    if (name) weights[i].name = name;
    else weights.splice(i, 1);
  }
  const operation = config(byName(graph, "operation"));
  for (const field of ["channelRatios", "randomInsertRatios"] as const) {
    const map = operation[field];
    if (!map || !Object.hasOwn(map, old)) continue;
    operation[field] = Object.fromEntries(
      Object.entries(map)
        .filter(([key]) => key !== old || name)
        .map(([key, value]) => [key === old ? name : key, value]),
    );
  }
}

export function removeChannel(graph: ServingGraph, catalog: Catalog, node: GraphNode) {
  const channel = config(node).recallType;
  if (!component(catalog, node)?.reusable || !channel) throw new Error(t("只能移除召回组件"));
  if (graph.nodes.filter((n) => component(catalog, n)?.reusable).length < 2) throw new Error(t("请至少保留一路召回"));
  const next = structuredClone(graph);
  next.nodes = next.nodes.filter((n) => n.name !== node.name);
  next.edges = next.edges.filter((e) => e.from !== node.name && e.to !== node.name);
  changeReferences(next, channel);
  if (!ancestors(next, "combine").has("user_trigger")) next.edges.push({ from: "user_trigger", to: "combine" });
  return next;
}

export function bindChannelChange(previous: ServingGraph, draft: ServingGraph, id: string) {
  const old = config(byName(previous, id)).recallType;
  const name = config(byName(draft, id)).recallType;
  if (!old || old === name) return draft;
  if (typeof name !== "string") throw new Error(t("请填写 recallType"));
  checkIdentity(previous, name);
  const next = structuredClone(draft);
  changeReferences(next, old, name);
  return next;
}
