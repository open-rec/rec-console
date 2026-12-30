import { t } from "../i18n";
import { PublicationHistory, VersionDiff } from "../shared/PublicationHistory";
import { useConfirm } from "../shared/ConfirmDialog";
import { Field, NumberField } from "../shared/Controls";
import { api, errorMessage } from "../shared/api";
import { LoadingState, Notice } from "../shared/Page";
import { useState } from "react";
import type { Limits } from "../shared/catalog";
import { useResource } from "../shared/useResource";

type DagConfig = {
  schedule: string;
  algorithms: string[];
  default_revision: string;
  max_index_versions: number;
  retries: number;
  retry_delay_minutes: number;
};
type Release = {
  version: string | null;
  config: DagConfig;
  history: { version: string; config?: DagConfig }[];
  file_synced?: boolean;
  airflow_reparse?: "requested" | "pending";
  warning?: string;
};

type Props = {
  dagId: string;
  labels: Record<string, string>;
  limits: Limits;
  onDirty: (dirty: boolean) => void;
};

export default function DagConfigEditor({ dagId, labels, limits, onDirty }: Props) {
  const confirm = useConfirm();
  const path = `/api/dag-configs/${encodeURIComponent(dagId)}`;
  const { data, error } = useResource<Release>(path);
  const [release, setRelease] = useState<Release>();
  const [compare, setCompare] = useState("");
  const [draft, setDraft] = useState<DagConfig>();
  const [busy, setBusy] = useState("");
  const [failure, setFailure] = useState("");
  const current = release ?? data;
  if (!current) return <LoadingState error={error}>{t("正在读取调度配置…")}</LoadingState>;

  const config = draft ?? current.config;
  const selected = current.history.find((item) => item.version === compare);
  const order = [...config.algorithms, ...Object.keys(labels).filter((item) => !config.algorithms.includes(item))];

  function change(fields: Partial<DagConfig>) {
    setDraft({ ...config, ...fields });
    onDirty(true);
    setFailure("");
  }

  function move(index: number, offset: number) {
    const algorithms = [...config.algorithms];
    const target = index + offset;
    [algorithms[index], algorithms[target]] = [algorithms[target], algorithms[index]];
    change({ algorithms });
  }

  async function save(action: "publish" | "rollback") {
    if (
      !(await confirm({
        action: action === "rollback" ? t("回滚配置") : t("发布配置"),
        target: dagId,
        description:
          action === "rollback"
            ? t("当前修改将被上一个配置版本覆盖。")
            : t("将按 {0} 调度 {1} 个算法，并请求 Airflow 重新解析。", config.schedule, config.algorithms.length),
        danger: action === "rollback",
      }))
    )
      return;
    setBusy(action);
    setFailure("");
    try {
      const next = await api<Release>(`${path}/${action}`, {
        method: "POST",
        body: action === "publish" ? config : {},
      });
      setRelease(next);
      setCompare("");
      setDraft(undefined);
      onDirty(false);
    } catch (reason) {
      setFailure(errorMessage(reason, t("无法保存配置")));
    } finally {
      setBusy("");
    }
  }

  return (
    <form
      className="config-panel"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && config.algorithms.length) void save("publish");
      }}
    >
      <div className="panel-title">
        <span>{t("调度与索引")}{draft ? t(" · 未发布") : ""}</span>
        <small>{t("当前版本")} {current.version || t("默认配置")}</small>
      </div>
      <Notice
        inline
        error={failure}
        message={
          !draft &&
          release && (
            <>
              {t("配置已保存，")}
              {release.airflow_reparse === "pending"
                ? t("等待 Airflow 重新解析。{0}", release.warning || "")
                : t("已请求 Airflow 重新解析。")}
            </>
          )
        }
      />
      <fieldset className="config-grid" disabled={!!busy}>
        <Field label={t("调度周期")}>
          <input required value={config.schedule} onChange={(e) => change({ schedule: e.target.value })} />
        </Field>
        <Field label={t("默认 revision")}>
          <input
            required
            pattern="r[0-9]{3,}"
            title={t("例如 r001")}
            value={config.default_revision}
            onChange={(e) => change({ default_revision: e.target.value })}
          />
        </Field>
        {(["max_index_versions", "retries", "retry_delay_minutes"] as const).map((key) => (
          <NumberField
            key={key}
            label={
              {
                max_index_versions: t("索引保留数"),
                retries: t("失败重试次数"),
                retry_delay_minutes: t("重试间隔（分钟）"),
              }[key]
            }
            min={limits[key][0]}
            max={limits[key][1]}
            value={config[key]}
            onChange={(value) => change({ [key]: value })}
          />
        ))}
        <fieldset>
          <legend>{t("算法与依赖顺序")}</legend>
          {order.map((algorithm, index) => {
            const active = index < config.algorithms.length;
            return (
              <div className="algorithm-order" key={algorithm}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={(e) =>
                      change({
                        algorithms: e.target.checked
                          ? [...config.algorithms, algorithm]
                          : config.algorithms.filter((item) => item !== algorithm),
                      })
                    }
                  />
                  {labels[algorithm] ?? algorithm}
                </label>
                {active && (
                  <span>
                    <button
                      type="button"
                      aria-label={t("上移 {0}", labels[algorithm] ?? algorithm)}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={t("下移 {0}", labels[algorithm] ?? algorithm)}
                      disabled={index === config.algorithms.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      ↓
                    </button>
                  </span>
                )}
              </div>
            );
          })}
        </fieldset>
      </fieldset>
      {current.file_synced === false && <div className="ops-warning">{t("Airflow 共享配置文件与记录不一致，请核对挂载。")}</div>}
      {current.history.length > 1 && (
        <div className="version-diff">
          <Field label={t("历史版本对比")}>
            <select value={compare} onChange={(e) => setCompare(e.target.value)}>
              <option value="">{t("选择历史配置")}</option>
              {current.history.filter((r) => r.version !== current.version && r.config).map((r) =>
                <option key={r.version} value={r.version}>{r.version}</option>)}
            </select>
          </Field>
          {selected?.config && selected.version !== current.version &&
            <VersionDiff before={current.config} after={selected.config} />}
        </div>
      )}
      <PublicationHistory key={current.version} kind="dag" resource={dagId} label={t("调度配置记录")} />
      <div className="config-actions">
        <span>{t("保留")} {current.history.length} {t("个配置版本")}</span>
        <button
          type="button"
          onClick={() => void save("rollback")}
          disabled={current.history.length < 2 || !!busy}
        >
          {t("回滚配置")}
        </button>
        <button type="submit" className="primary" disabled={!!busy || !config.algorithms.length}>
          {busy === "publish" ? t("发布中…") : t("校验并发布")}
        </button>
      </div>
    </form>
  );
}
