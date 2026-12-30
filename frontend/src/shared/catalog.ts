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

import { message } from "../i18n";
function labels(entries: Record<string, string>) {
  return Object.fromEntries(Object.entries(entries).map(([id, text]) => [id, message(text)]));
}
export function localizeCatalog(catalog: Catalog): Catalog {
  return {
    ...catalog,
    indexes: labels(catalog.indexes),
    groups: catalog.groups.map(({ title, items }) => ({
      title: message(title),
      items: items.map((item) => ({
        ...item,
        name: message(item.name),
        algorithms: item.algorithms && labels(item.algorithms),
      })),
    })),
  };
}
