import { locale } from "../../i18n";
import { t } from "../../i18n";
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
  draft: t("草稿"),
  running: t("运行中"),
  paused: t("已暂停"),
  stopped: t("已结束"),
  promoted: t("已推广"),
  create: t("创建实验"),
  start: t("启动实验"),
  pause: t("暂停实验"),
  stop: t("结束实验"),
  rename: t("改名"),
  revise: t("新建修订"),
  restore: t("恢复生效计划"),
  rollback: t("撤销推广"),
  promote: t("推广 B 组"),
};
export const stamp = (ms?: number | null) =>
  ms ? new Date(ms).toLocaleString(locale, { hour12: false }) : "—";
export const key = () => Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
export const root = "/api/experiments";
