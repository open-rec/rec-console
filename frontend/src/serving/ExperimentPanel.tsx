import { t } from "../i18n";
import { useState } from "react";
import type { GraphController } from "./useServingGraph";
type Props = Pick<
  GraphController,
  | "experiment"
  | "experiments"
  | "busy"
  | "switchExperiment"
  | "deleteExperiment"
  | "setExperimentEnabled"
  | "createExperiment"
>;
export function ExperimentPanel({
  experiment,
  experiments,
  busy,
  switchExperiment,
  deleteExperiment,
  setExperimentEnabled,
  createExperiment,
}: Props) {
  const [newExperiment, setNewExperiment] = useState("");
  const experimentNameValid = /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(newExperiment.trim());
  return (
    <>
      <section className="panel ab-config">
        <div className="panel-title">
          <span>{t("运行图管理")}</span>
          <small>{t("{0} 个方案 · 请求参数 params.ab", Object.keys(experiments).length)}</small>
        </div>
        <form
          className="experiment-create"
          onSubmit={async (event) => {
            event.preventDefault();
            if (experimentNameValid && !busy && (await createExperiment(newExperiment.trim()))) setNewExperiment("");
          }}
        >
          <label>
            <input
              aria-label={t("新方案名")}
              disabled={busy}
              placeholder={t("方案名，例如 test1 或 rank_v2")}
              value={newExperiment}
              onChange={(event) => setNewExperiment(event.target.value)}
            />
            <small>{t("字母开头，仅允许英文字母、数字和下划线，最长 64 位")}</small>
          </label>
          <button className="primary" disabled={busy || !experimentNameValid} type="submit">
            {t("新增方案")}
          </button>
        </form>
        <div className="experiment-list">
          {Object.values(experiments).map((item) => (
            <article key={item.experiment} className={experiment === item.experiment ? "selected" : ""}>
              <button className="experiment-select" disabled={busy} onClick={() => switchExperiment(item.experiment)}>
                <strong>{item.experiment}</strong>
                <small>{item.version || "draft"}</small>
                <i className={item.enabled ? "enabled" : "disabled"}>
                  {item.enabled ? t("已启用") : item.version === "draft" ? t("待发布") : t("已关闭")}
                </i>
              </button>
              {item.experiment !== "default" && (
                <div>
                  <button
                    disabled={busy || item.version === "draft"}
                    title={item.version === "draft" ? t("请先选择该方案并发布 Serving Graph") : ""}
                    onClick={() => void setExperimentEnabled(item.experiment, !item.enabled)}
                  >
                    {item.enabled ? t("关闭") : item.version === "draft" ? t("请先发布") : t("启用")}
                  </button>
                  <button className="danger" disabled={busy} onClick={() => void deleteExperiment(item.experiment)}>
                    {t("删除")}
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
        <div className="experiment-routing-note">
          <label>
            {t("当前编辑方案")}
            <select disabled={busy} value={experiment} onChange={(event) => switchExperiment(event.target.value)}>
              {Object.keys(experiments).map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <span>
            {t("手动指定")} <code>params.ab={experiment}</code> {t("前请先通过路由接口完成预热。在线实验会在启动时验证方案。")}
          </span>
        </div>
      </section>
      {experiments[experiment]?.version === "draft" && (
        <div className="notice page-notice">
          {t("方案")} {experiment} {t("当前是草稿。请完成下方 Serving Graph 配置并点击“发布方案")} {experiment}
          {t("”，发布成功后才能启用。")}
        </div>
      )}
    </>
  );
}
