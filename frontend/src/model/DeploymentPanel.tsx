import { t } from "../i18n";
import { PublicationHistory } from "../shared/PublicationHistory";
import { useState } from "react";
import { RuntimeStatus, matchesModel } from "./RuntimeStatus";
import { VersionComparison, releaseKey } from "./VersionComparison";
import { featureRoles, roleLabels, type Runtime, type Release, type Releases, type Target } from "./types";
type Props = {
  target: Target;
  runtime?: Runtime;
  releases?: Releases;
  busy: boolean;
  deploy: (release?: Release) => void;
  copy: (release: Release) => void;
};
export function DeploymentPanel({ target, runtime, releases, busy, deploy, copy }: Props) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const all = releases?.releases ?? [];
  const visible = all.filter(
    (r) =>
      (!kind || r.model_type === kind) && releaseKey(r).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const pair = selected.map((id) => all.find((r) => releaseKey(r) === id)).filter((r): r is Release => !!r);
  const model = target === "item" ? runtime?.model : runtime?.user_model;
  return (
    <>
      <RuntimeStatus target={target} runtime={runtime} releases={releases} />
      <PublicationHistory key={target + releases?.active?.version} kind="model" resource={target} label={t("模型部署记录")} />
      <section className="panel model-releases">
        <div className="panel-title">
          <span>{t("已训练版本")}</span>
          <button
            disabled={!releases?.rollback_target || !!releases?.pending || !runtime || busy}
            onClick={() => void deploy()}
          >
            {releases?.rollback_target
              ? t("回滚到 {0}/{1}", releases.rollback_target.scene, releases.rollback_target.version)
              : t("暂无可回滚版本")}
          </button>
        </div>
        <div className="ops-tools">
          <input
            type="search"
            aria-label={t("搜索排序版本")}
            placeholder={t("搜索场景或版本号")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select aria-label={t("筛选模型类型")} value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="">{t("全部模型")}</option>
            <option value="lr">LR</option>
            <option value="fm">FM</option>
            <option value="lightgbm">LightGBM</option>
          </select>
          <span>
            {visible.length} / {all.length} {t("个版本 · 选择两个版本对比")}
          </span>
          {!!selected.length && (
            <button className="text-action" onClick={() => setSelected([])}>
              {t("清空对比 (")}{pair.length}/2)
            </button>
          )}
        </div>
        {pair.length === 2 && <VersionComparison pair={pair} />}
        <div className="model-version-list">
          {visible.map((release) => {
            const active = matchesModel(target, release, model);
            const id = releaseKey(release);
            const checked = selected.includes(id);
            return (
              <article key={`${release.scene}/${release.version}`} className={active ? "active" : ""}>
                <div className="model-version-title">
                  <label className="compare-option">
                    <input
                      type="checkbox"
                      aria-label={t("对比 {0}", id)}
                      checked={checked}
                      disabled={!checked && pair.length >= 2}
                      onChange={() =>
                        setSelected(
                          checked ? selected.filter((v) => v !== id) : [...pair.map(releaseKey), id],
                        )
                      }
                    />{" "}
                    {t("对比")}
                  </label>
                  <strong>
                    {release.scene}/{release.version}
                  </strong>
                  <span>
                    {release.gate?.passed ? t("评估通过") : t("未通过评估")} · {release.model_type.toUpperCase()} ·
                    AUC {release.metrics?.auc?.toFixed(4) ?? "—"} {t("· 样本")} {release.metrics?.samples ?? "—"} {t("· 维度")} {release.input_dim ?? "—"}
                  </span>
                  <button
                    disabled={
                      busy ||
                      !runtime ||
                      active ||
                      !release.gate?.passed ||
                      !!releases?.pending
                    }
                    onClick={() => void deploy(release)}
                  >
                    {active ? t("当前部署") : t("部署此版本")}
                  </button>
                </div>
                <details>
                  <summary>{t("查看固定特征与训练配置")}</summary>
                  {release.feature_selection ? (
                    <>
                      {featureRoles.map((role) => (
                        <p key={role}>
                          <b>{roleLabels[role]}：</b>
                          {(release.feature_selection![role] || []).join("、")}
                        </p>
                      ))}
                      <button onClick={() => copy(release)}>{t("复制特征配置并重新训练")}</button>
                    </>
                  ) : (
                    <p>{t("历史版本未记录可复制的特征清单，保留原编码产物。")}</p>
                  )}
                  <pre>{JSON.stringify(release.training_config || {}, null, 2)}</pre>
                </details>
              </article>
            );
          })}
          {!!all.length && !visible.length && <div className="empty">{t("没有匹配的版本")}</div>}
          {releases?.releases.length === 0 && <div className="empty">{t("训练评估通过后，版本将在这里显示。")}</div>}
        </div>
      </section>
    </>
  );
}
