import { api } from "../shared/api";
import type { ServingGraph } from "./graph";

export type GraphRelease = { version: string; published_at?: string; checksum?: string };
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
  experiments?: Record<string, ExperimentRuntime>;
};

const root = "/api/serving-graph";
const experiments = `${root}/experiments`;
export const serving = {
  read: (experiment: string, signal: AbortSignal) =>
    api<Snapshot>(`${root}?experiment=${encodeURIComponent(experiment)}`, { signal }),
  publish: (experiment: string, graph: ServingGraph) =>
    api<GraphRelease>(`${root}/publish`, { method: "POST", body: { graph, experiment } }),
  rollback: (experiment: string, version: string) =>
    api(`${root}/rollback`, { method: "POST", body: { experiment, version } }),
  create: (name: string) => api(experiments, { method: "POST", body: { name } }),
  enable: (name: string, enabled: boolean) =>
    api(`${experiments}/${encodeURIComponent(name)}/enabled`, { method: "PUT", body: { enabled } }),
  remove: (name: string) => api(`${experiments}/${encodeURIComponent(name)}`, { method: "DELETE" }),
};
