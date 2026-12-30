import { t } from "../i18n";
import type { GraphNode, ServingGraph } from "./graph";

export function patchNode(graph: ServingGraph, name: string, patch: Partial<GraphNode>): ServingGraph {
  return {
    ...graph,
    nodes: graph.nodes.map((node) => (node.name === name ? { ...node, ...patch } : node)),
  };
}

export function assembleGraph(graph: ServingGraph, name: string, content: string) {
  const invalid = graph.nodes.find((node) => !Number.isInteger(node.timeout) || node.timeout < 1);
  if (invalid) throw new Error(t("{0} 的超时必须为正整数", invalid.name));
  return patchNode(graph, name, { content: JSON.parse(content) });
}

export function operationPreset(content: string, operationName: string) {
  const parsed = JSON.parse(content) as Record<string, unknown>;
  const next: Record<string, unknown> = { ...parsed, operationName };
  if (operationName === "BalancedDiversityOperationRule") {
    Object.assign(next, {
      diversityDimensions: ["category"],
      windowSize: 10,
      repeatK: 2,
      diversifySlots: 2,
      diversifyPoolSize: 1000,
    });
  } else if (parsed.operationName === "BalancedDiversityOperationRule") {
    Object.assign(next, { diversifySlots: 0, diversifyPoolSize: 40 });
  }
  if (operationName === "SlidingWindowDiversityOperationRule") next.channelRatios = {};
  if (operationName === "WeightedChannelOperationRule") next.diversityDimensions = [];
  return next;
}
