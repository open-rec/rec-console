export type Target = "item" | "user";
export type Kind = "lr" | "fm" | "lightgbm";
export const featureRoles = ["user", "candidate", "session", "context", "interaction"] as const;
export type Role = (typeof featureRoles)[number];
export type Selection = { user: string[]; candidate: string[] } & Partial<
  Record<"session" | "context" | "interaction", string[]>
>;
export const roleLabels: Record<Role, string> = {
  user: "源用户特征",
  candidate: "候选特征",
  session: "会话特征",
  context: "请求上下文",
  interaction: "用户候选交互",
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
export type Release = {
  version: string;
  scene: string;
  model_type: Kind;
  target_type?: Target;
  feature_selection?: Selection;
  feature_set?: string;
  input_dim?: number;
  training_config?: Record<string, unknown>;
  metrics?: { auc?: number; samples?: number };
  gate?: { passed: boolean };
};
export type Releases = {
  pending: Release | null;
  rollback_target: Release | null;
  active_version: string | null;
  active: Release | null;
  releases: Release[];
};
export type Runtime = {
  ready: boolean;
  model_loaded: boolean;
  user_model_loaded: boolean;
  model?: { path: string };
  user_model?: { path: string };
};
export type Run = {
  dag_run_id: string;
  state: string;
  start_date?: string;
  conf?: { model_type?: Kind; target_type?: Target; revision?: string };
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
