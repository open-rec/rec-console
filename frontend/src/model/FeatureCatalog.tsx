import { DataTable } from "../shared/Controls";
import { featureRoles, type Catalog, type Kind } from "./types";
type Props = { catalog?: Catalog; query: string; setQuery: (query: string) => void };
export function FeatureCatalog({ catalog, query, setQuery }: Props) {
  const families = catalog?.taxonomy.families ?? [];
  const rows = (catalog?.features ?? [])
    .filter((f) => [f.id, f.name, f.description].some((value) => value?.includes(query)))
    .sort((a, b) => `${a.family}:${a.entity}:${a.id}`.localeCompare(`${b.family}:${b.entity}:${b.id}`));
  return (
    <section className="panel feature-catalog">
      <div className="panel-title">
        <span>全局特征目录 · v{catalog?.catalog_version || "—"}</span>
        <input
          aria-label="搜索特征"
          placeholder="搜索特征名称"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <p>
        展示已声明的计算与模型支持能力。训练页仅开放当前集群流水线已接通的特征。训练与部署时还会检查数据是否可用。
      </p>
      <DataTable
        label="全局特征目录"
        columns={["特征", "实体 / 类别", "定义版本 / 类型", "离线 / 在线实现", "支持模型"]}
        empty={rows.length ? undefined : catalog ? "没有匹配的特征" : "正在读取特征目录…"}
      >
        {rows.map((feature) => (
          <tr key={feature.id}>
            <td>
              <strong>{feature.id}</strong>
              <small>{feature.description}</small>
            </td>
            <td>
              {feature.entity} · {families.find((family) => family.id === feature.family)?.label || feature.family}
            </td>
            <td>
              v{feature.definition_version} · {feature.value_type}
            </td>
            <td>
              {feature.materialization.offline ? "已实现" : "未实现"} /{" "}
              {feature.materialization.online ? "已实现" : "未实现"}
            </td>
            <td>
              {(["lr", "fm", "lightgbm"] as Kind[])
                .filter((model) =>
                  Object.values(catalog?.models[model] ?? {}).some((roles) =>
                    featureRoles.some((role) => (roles[role] || []).includes(feature.id)),
                  ),
                )
                .map((model) => model.toUpperCase())
                .join(" / ") || "暂无"}
            </td>
          </tr>
        ))}
      </DataTable>
    </section>
  );
}
