import { useMemo, useRef, useState } from "react";
import { graphLayout } from "./graph";
import type { GraphController } from "./useServingGraph";

export function GraphCanvas({
  graph,
  selected,
  selectNode,
  busy,
}: Pick<GraphController, "graph" | "selected" | "selectNode" | "busy">) {
  const [zoom, setZoom] = useState(1);
  const graphViewport = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => (graph ? graphLayout(graph) : null), [graph]);
  function fitGraph() {
    if (!layout || !graphViewport.current) return;
    const viewport = graphViewport.current;
    setZoom(
      Math.max(
        0.35,
        Math.min(1, (viewport.clientWidth - 28) / layout.width, (viewport.clientHeight - 28) / layout.height),
      ),
    );
    viewport.scrollTo({ left: 0, top: 0, behavior: "smooth" });
  }
  return (
    <div className="panel graph-panel">
      <div className="panel-title">
        <span>在线推荐执行图</span>
        <div className="graph-tools">
          <small>{Math.round(zoom * 100)}%</small>
          <button onClick={() => setZoom(Math.max(0.35, zoom - 0.1))}>−</button>
          <button onClick={() => setZoom(Math.min(1.8, zoom + 0.1))}>＋</button>
          <button onClick={() => setZoom(1)}>1:1</button>
          <button onClick={fitGraph}>适应窗口</button>
        </div>
      </div>
      <div className="graph-scroll" ref={graphViewport}>
        {graph && layout && (
          <div className="graph-scale" style={{ width: layout.width * zoom, height: layout.height * zoom }}>
            <div
              className="graph-canvas"
              style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})` }}
            >
              <svg width={layout.width} height={layout.height}>
                <defs>
                  <marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                    <path d="M0,0 L8,4 L0,8 z" />
                  </marker>
                </defs>
                {graph.edges.map((edge, index) => {
                  const from = layout.positions.get(edge.from)!;
                  const to = layout.positions.get(edge.to)!;
                  const middleY = (from.y + 52 + to.y) / 2;
                  return (
                    <path
                      key={`${edge.from}-${edge.to}-${index}`}
                      className="graph-edge"
                      markerEnd="url(#arrow)"
                      d={`M ${from.x + 66} ${from.y + 52} C ${from.x + 66} ${middleY}, ${to.x + 66} ${middleY}, ${to.x + 66} ${to.y}`}
                    />
                  );
                })}
              </svg>
              {graph.nodes.map((item) => {
                const pos = layout.positions.get(item.name)!;
                return (
                  <button
                    key={item.name}
                    style={{ left: pos.x, top: pos.y }}
                    disabled={busy}
                    onClick={() => selectNode(item.name)}
                    className={`graph-node ${item.open ? "open" : "closed"} ${selected === item.name ? "selected" : ""}`}
                  >
                    <span>{item.name}</span>
                    <small>
                      {item.open ? "OPEN" : "CLOSED"} · {Number.isFinite(item.timeout) ? item.timeout : "—"}ms
                    </small>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
