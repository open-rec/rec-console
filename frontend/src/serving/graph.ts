export type GraphNode = {
  name: string;
  clazz: string;
  configClazz?: string | null;
  open: boolean;
  timeout: number;
  content: unknown;
};
export type GraphEdge = { from: string; to: string };
export type ServingGraph = { nodes: GraphNode[]; edges: GraphEdge[] };

export function graphLayout(graph: ServingGraph) {
  const level = new Map(graph.nodes.map((node) => [node.name, 0]));
  const incoming = new Map(graph.nodes.map((node) => [node.name, 0]));
  graph.edges.forEach((edge) => incoming.set(edge.to, (incoming.get(edge.to) || 0) + 1));
  const trigger = graph.nodes.find((node) => {
    const normalized = node.name.toLowerCase().replace(/[^a-z0-9]/g, "");
    return normalized === "usertrigger" || normalized === "trigger";
  })?.name;
  if (trigger) {
    level.set(trigger, 0);
    graph.nodes.forEach((node) => {
      if (node.name !== trigger && (level.get(node.name) || 0) === 0) level.set(node.name, 1);
    });
  }
  const queue = graph.nodes.filter((node) => incoming.get(node.name) === 0).map((node) => node.name);
  while (queue.length) {
    const name = queue.shift()!;
    graph.edges
      .filter((edge) => edge.from === name)
      .forEach((edge) => {
        level.set(edge.to, Math.max(level.get(edge.to) || 0, (level.get(name) || 0) + 1));
        incoming.set(edge.to, (incoming.get(edge.to) || 0) - 1);
        if (incoming.get(edge.to) === 0) queue.push(edge.to);
      });
  }
  const layers = new Map<number, string[]>();
  graph.nodes.forEach((node) =>
    layers.set(level.get(node.name) || 0, [...(layers.get(level.get(node.name) || 0) || []), node.name]),
  );
  const maxColumns = Math.max(1, ...Array.from(layers.values()).map((items) => items.length));
  const positions = new Map<string, { x: number; y: number }>();
  layers.forEach((items, layer) =>
    items.forEach((name, column) =>
      positions.set(name, {
        x: 32 + column * 178 + (maxColumns - items.length) * 89,
        y: 34 + layer * 110,
      }),
    ),
  );
  return { positions, width: Math.max(760, 70 + maxColumns * 178), height: Math.max(360, 86 + layers.size * 110) };
}
