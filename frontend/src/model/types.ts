import { t } from "../i18n";
export type Target = "item" | "user";
export type Kind = "lr" | "fm" | "lightgbm";
export const featureRoles = ["user", "candidate", "session", "context", "interaction"] as const;
export type Role = (typeof featureRoles)[number];
export type Selection = { user: string[]; candidate: string[] } & Partial<
  Record<"session" | "context" | "interaction", string[]>
>;
export const roleLabels: Record<Role, string> = {
  user: t("源用户特征"),
  candidate: t("候选特征"),
  session: t("会话特征"),
  context: t("请求上下文"),
  interaction: t("用户候选交互"),
};
export type Feature = {
  id: string;
  name: string;
  entity: string;
  family: string;
  group: string;
  description: string;
  value_type: string;
  definition_version: number;
  status: string;
  scenes?: string[];
  materialization: { online: boolean; offline: boolean };
};
export type Taxon = { id: string; label: string; description?: string };
export type Catalog = {
  catalog_version: number;
  features: Feature[];
  taxonomy: { families: Taxon[]; scenes: Taxon[] };
  models: Record<Kind, Record<Target, Selection>>;
  training_models?: Record<Kind, Record<Target, Selection>>;
};
type ArtifactDigests = { model: string; feature: string };
export type Release = {
  digests?: ArtifactDigests;
  version: string;
  scene: string;
  model_type: Kind;
  target_type?: Target;
  feature_selection?: Selection;
  feature_set?: string;
  input_dim?: number;
  business_date?: string;
  model?: string;
  runtime?: { path?: string };
  catalog_version?: number;
  training_config?: Record<string, unknown>;
  metrics?: { auc?: number; samples?: number; validation_samples?: number; positive_rate?: number };
  gate?: { passed: boolean; min_auc?: number };
};
export type Releases = {
  pending: Release | null;
  rollback_target: Release | null;
  active_version: string | null;
  active: Release | null;
  releases: Release[];
};
export type LoadedModel = {
  digests?: ArtifactDigests;
  path: string;
  type?: string;
  dim?: number;
  device?: string;
  feature_set?: string;
  catalog_version?: number;
  target_type?: Target;
};
export type Runtime = {
  model_runtime?: {
    managed: boolean;
    current: Partial<Record<Target, number>>;
    desired: Partial<Record<Target, number>>;
    unavailable_targets: Target[];
    source: Partial<Record<Target, string>>;
  };
  ready: boolean;
  model_loaded: boolean;
  user_model_loaded: boolean;
  targets_ready?: Partial<Record<Target, boolean>>;
  model?: LoadedModel;
  user_model?: LoadedModel;
};
export type Run = {
  dag_run_id: string;
  state: string;
  start_date?: string;
  duration?: number;
  conf?: { model_type?: Kind; target_type?: Target; revision?: string; scene?: string };
};

export type Tab = "features" | "training" | "deployment";
export type Training = {
  model_type: Kind;
  business_date: string;
  revision: string;
  scene: string;
  epochs: number;
  batch_size: number;
  validation_ratio: number;
  min_auc: number;
  factor_dim: number;
};
