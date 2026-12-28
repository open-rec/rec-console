export type Workflow = {
  id: string;
  name: string;
  algorithms?: Record<string, string>;
  rollback?: boolean;
  requires_algorithm?: boolean;
};

export type Group = { title: string; items: Workflow[] };
export type Limits = Record<"max_index_versions" | "retries" | "retry_delay_minutes", [number, number]>;
export type Catalog = { version: number; groups: Group[]; indexes: Record<string, string>; limits: Limits };
