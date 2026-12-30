import { api } from "../shared/api";
import type { Catalog, Target } from "./topology";
import type { ServingGraph } from "./graph";

export type GraphRelease = { version: string; graph?: ServingGraph; published_at?: string; checksum?: string };
export type ExperimentRuntime = {
  experiment: string;
  version: string;
  checksum?: string;
  loadedAt?: string;
  enabled: boolean;
};
export type Snapshot = {
  version: string | null;
  checksum: string | null;
  graph: ServingGraph;
  history: GraphRelease[];
  publication?: { status: "ACTIVE" | "PENDING" | "DRIFT" | "DRAFT"; desired?: string };
  experiments?: Record<string, ExperimentRuntime>;
};

const root = "/api/serving-graph";
const experiments = `${root}/experiments`;
export const serving = {
  read: (target: Target, experiment: string, signal: AbortSignal) =>
    api<Snapshot>(`${root}?target=${target}&experiment=${encodeURIComponent(experiment)}`, { signal }),
  catalog: (target: Target, signal: AbortSignal) => api<Catalog>(`${root}/components?target=${target}`, { signal }),
  validate: (target: Target, graph: ServingGraph) =>
    api<{ nodes: number; edges: number; checksum: string }>(`${root}/validate`, {
      method: "POST",
      body: { target, graph },
    }),
  publish: (target: Target, experiment: string, graph: ServingGraph, expected?: string | null) =>
    api<GraphRelease>(`${root}/publish`, { method: "POST", body: { target, graph, experiment, expected } }),
  rollback: (target: Target, experiment: string, version: string, expected?: string | null) =>
    api(`${root}/rollback`, { method: "POST", body: { target, experiment, version, expected } }),
  create: (name: string) => api(experiments, { method: "POST", body: { name } }),
  enable: (name: string, enabled: boolean) =>
    api(`${experiments}/${encodeURIComponent(name)}/enabled`, { method: "PUT", body: { enabled } }),
  remove: (name: string) => api(`${experiments}/${encodeURIComponent(name)}`, { method: "DELETE" }),
};
