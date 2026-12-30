import { t } from "../i18n";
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
        <span>{t("全局特征目录 · v")}{catalog?.catalog_version || "—"}</span>
        <input
          aria-label={t("搜索特征")}
          placeholder={t("搜索特征名称")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <p>
        {t("展示已声明的计算与模型支持能力。训练页仅开放当前集群流水线已接通的特征。训练与部署时还会检查数据是否可用。")}
      </p>
      <DataTable
        label={t("全局特征目录")}
        columns={[t("特征"), t("实体 / 类别"), t("定义版本 / 类型"), t("离线 / 在线实现"), t("支持模型")]}
        empty={rows.length ? undefined : catalog ? t("没有匹配的特征") : t("正在读取特征目录…")}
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
              {feature.materialization.offline ? t("已实现") : t("未实现")} /{" "}
              {feature.materialization.online ? t("已实现") : t("未实现")}
            </td>
            <td>
              {(["lr", "fm", "lightgbm"] as Kind[])
                .filter((model) =>
                  Object.values(catalog?.models[model] ?? {}).some((roles) =>
                    featureRoles.some((role) => (roles[role] || []).includes(feature.id)),
                  ),
                )
                .map((model) => model.toUpperCase())
                .join(" / ") || t("暂无")}
            </td>
          </tr>
        ))}
      </DataTable>
    </section>
  );
}
