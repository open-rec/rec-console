export type Definition = {
  name: string;
  owner: string;
  hypothesis: string;
  scene: string;
  attribute: string;
  value: string;
  trafficBps: number;
  bWeightBps: number;
  a: string;
  b: string;
  minUsers: number;
  minLiftBps: number;
  maxP99: number;
  hours: number;
};
type Pin = { runtime: string; version: string; checksum: string };
export type Plan = { ab_id: string; revision: number; name: string; scene: string; a: Pin; b: Pin };
export type Experiment = {
  plan: Plan;
  definition: Definition;
  version: number;
  revisions: string[];
  state: string;
  started: number | null;
  stopped: number | null;
  audit: { at: number; revision: number; actor: string; action: string; reason: string }[];
};
export type Routing = {
  sampleUser?: string;
  sampleScene?: string;
  param: string;
  defaultExperiment: string;
  routes: Record<string, string>;
};
export type Catalog = {
  experiments: Experiment[];
  routing: Routing;
  active: string[];
  synced: boolean;
  replicaSync?: { matched: number; total: number; unavailable: number } | null;
  runtimes: Record<string, { enabled: boolean; checksum: string; version: string }>;
};
export type Report = {
  id: string;
  plan: Plan;
  definition: Definition;
  asOf: number;
  started: number;
  stopped?: number;
  groups: Record<string, Record<string, number>>;
  blockers: string[];
  cluster: boolean;
  delta: number | null;
  interval: [number, number] | null;
  srm: number | null;
  lost: number;
};
export const names: Record<string, string> = {
  draft: "草稿",
  running: "运行中",
  paused: "已暂停",
  stopped: "已结束",
  promoted: "已推广",
  create: "创建实验",
  start: "启动实验",
  pause: "暂停实验",
  stop: "结束实验",
  rename: "改名",
  revise: "新建修订",
  restore: "恢复生效计划",
  rollback: "撤销推广",
  promote: "推广 B 组",
};
export const stamp = (ms?: number | null) =>
  ms ? new Date(ms).toLocaleString("zh-CN", { hour12: false }) : "—";
export const key = () => Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
export const root = "/api/experiments";
