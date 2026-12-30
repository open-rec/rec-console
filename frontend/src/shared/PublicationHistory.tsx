import { t } from "../i18n";
import { useState } from "react";
import { DataTable } from "./Controls";
import { useResource } from "./useResource";

type Operation = {
  id: string;
  action: string;
  actor: string;
  reason: string;
  version: string;
  previous_version?: string;
  status: "PENDING" | "CONFIRMED" | "REJECTED";
  started_at: string;
};
type History = { managed: boolean; history: Operation[] };
type Props = { kind: string; resource: string; label?: string };
const labels: Record<string, string> = {
  resolve: t("人工核对"), publish: t("发布"), rollback: t("回滚"), activate: t("激活"), switch: t("切换"), observe: t("首次登记"),
  import: t("历史导入"), restore: t("恢复"), configure: t("配置"), create: t("创建"), delete: t("删除"),
  enable: t("启用"), disable: t("停用"),
};
const states = { PENDING: t("待确认"), CONFIRMED: t("已确认"), REJECTED: t("已拒绝") };

function Records({ kind, resource }: Props) {
  const { data, error } = useResource<History>(`/api/runtime/${kind}?resource=${encodeURIComponent(resource)}`);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <p>{t("正在读取操作记录…")}</p>;
  if (!data.managed) return <p>{t("当前使用文件存储，未启用数据库审计。")}</p>;
  return (
    <DataTable label={t("版本操作记录")} columns={[t("时间"), t("操作"), t("版本变更"), t("操作来源"), t("结果")]}
      empty={!data.history.length ? t("暂无记录") : undefined}>
      {data.history.map((row) => (
        <tr key={row.id}>
          <td>{new Date(row.started_at).toLocaleString()}</td>
          <td>{labels[row.action] ?? row.action}</td>
          <td><code>{row.previous_version && `${row.previous_version} → `}{row.version}</code></td>
          <td>{row.actor}{row.reason && ` · ${row.reason}`}</td>
          <td>{states[row.status]}</td>
        </tr>
      ))}
    </DataTable>
  );
}

export function PublicationHistory({ label = t("操作记录"), ...props }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <details className="publication-history" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{label} {t("· 最近 20 次")}</summary>
      {open && <Records {...props} />}
    </details>
  );
}

type Change = { field: string; before: string; after: string };
const display = (value: unknown) => value === undefined ? t("未设置") : JSON.stringify(value);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function differences(before: unknown, after: unknown, path = ""): Change[] {
  if (object(before) && object(after)) {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].sort().flatMap((key) =>
      differences(before[key], after[key], path ? `${path}.${key}` : key));
  }
  if (display(before) === display(after)) return [];
  return [{ field: path, before: display(before), after: display(after) }];
}

export function VersionDiff({ before, after }: { before: unknown; after: unknown }) {
  const rows = differences(before, after);
  return (
    <DataTable label={t("版本差异")} columns={[t("字段"), t("当前配置"), t("所选版本")]} empty={rows.length ? undefined : t("配置一致")}>
      {rows.map((row) => (
        <tr key={row.field}>
          <td>{row.field}</td>
          <td><code>{row.before}</code></td>
          <td><code>{row.after}</code></td>
        </tr>
      ))}
    </DataTable>
  );
}
