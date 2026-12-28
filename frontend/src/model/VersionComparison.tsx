import { DataTable } from "../shared/Controls";
import { featureRoles, type Release } from "./types";

export const releaseKey = (r: Release) => `${r.scene}/${r.version}`;
function features(r: Release) {
  return featureRoles.flatMap((role) =>
    (r.feature_selection?.[role] ?? []).map((name) => role + " · " + name),
  );
}

export function VersionComparison({ pair }: { pair: Release[] }) {
  const [a, b] = pair;
  const fields: [string, (r: Release) => string | number | undefined][] = [
    ["模型", (r) => r.model_type.toUpperCase()],
    ["业务日期", (r) => r.business_date],
    ["验证 AUC", (r) => r.metrics?.auc?.toFixed(4)],
    ["最低 AUC", (r) => r.gate?.min_auc],
    ["样本 / 验证样本", (r) => `${r.metrics?.samples ?? "—"} / ${r.metrics?.validation_samples ?? "—"}`],
    [
      "正样本占比",
      (r) =>
        r.metrics?.positive_rate == null ? undefined : (r.metrics.positive_rate * 100).toFixed(2) + "%",
    ],
    ["输入维度", (r) => r.input_dim],
    ["特征目录版本", (r) => r.catalog_version],
  ];
  const different =
    a.scene !== b.scene ||
    a.business_date !== b.business_date ||
    a.metrics?.validation_samples !== b.metrics?.validation_samples;
  const exclusive = (r: Release, other: Release) => {
    const shared = new Set(features(other));
    return features(r).filter((f) => !shared.has(f));
  };
  return (
    <section className="version-compare">
      <p>
        {different
          ? "场景、日期或验证样本数存在差异，AUC 不宜直接比较。"
          : "请确认两个版本的验证集和标签口径一致，再比较 AUC。"}
      </p>
      <DataTable label="排序版本对比" columns={["指标", releaseKey(a), releaseKey(b)]}>
        {fields.map(([name, format]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            {pair.map((r) => (
              <td key={releaseKey(r)}>{format(r) ?? "—"}</td>
            ))}
          </tr>
        ))}
        {a.feature_selection && b.feature_selection && (
          <tr>
            <th scope="row">仅此版本使用的特征</th>
            <td>{exclusive(a, b).join("、") || "无"}</td>
            <td>{exclusive(b, a).join("、") || "无"}</td>
          </tr>
        )}
      </DataTable>
    </section>
  );
}
