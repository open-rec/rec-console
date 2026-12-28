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
          <span>AB 实验与路由</span>
          <small>{Object.keys(experiments).length} 个 Runtime 实验 · 请求参数 params.ab</small>
        </div>
        <form
          className="experiment-create"
          onSubmit={async (event) => {
            event.preventDefault();
            if (experimentNameValid && !busy && (await createExperiment(newExperiment.trim())))
              setNewExperiment("");
          }}
        >
          <label>
            <input
              aria-label="新实验名"
              disabled={busy}
              placeholder="实验名，例如 test1 或 rank_v2"
              value={newExperiment}
              onChange={(event) => setNewExperiment(event.target.value)}
            />
            <small>字母开头，仅允许英文字母、数字和下划线，最长 64 位</small>
          </label>
          <button className="primary" disabled={busy || !experimentNameValid} type="submit">
            新增实验
          </button>
        </form>
        <div className="experiment-list">
          {Object.values(experiments).map((item) => (
            <article key={item.experiment} className={experiment === item.experiment ? "selected" : ""}>
              <button
                className="experiment-select"
                disabled={busy}
                onClick={() => switchExperiment(item.experiment)}
              >
                <strong>{item.experiment}</strong>
                <small>{item.version || "draft"}</small>
                <i className={item.enabled ? "enabled" : "disabled"}>
                  {item.enabled ? "已启用" : item.version === "draft" ? "待发布" : "已关闭"}
                </i>
              </button>
              {item.experiment !== "default" && (
                <div>
                  <button
                    disabled={busy || item.version === "draft"}
                    title={item.version === "draft" ? "请先选择该实验并发布 Serving Graph" : ""}
                    onClick={() => void setExperimentEnabled(item.experiment, !item.enabled)}
                  >
                    {item.enabled ? "关闭" : item.version === "draft" ? "请先发布" : "启用"}
                  </button>
                  <button
                    className="danger"
                    disabled={busy}
                    onClick={() => void deleteExperiment(item.experiment)}
                  >
                    删除
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
        <div className="experiment-routing-note">
          <label>
            当前编辑实验
            <select disabled={busy} value={experiment} onChange={(event) => switchExperiment(event.target.value)}>
              {Object.keys(experiments).map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <span>
            请求携带 <code>params.ab={experiment}</code> 将自动命中该实验；未启用时回退 default。
          </span>
        </div>
      </section>
      {experiments[experiment]?.version === "draft" && (
        <div className="notice page-notice">
          实验 {experiment} 当前是草稿。请完成下方 Serving Graph 配置并点击“发布实验 {experiment}
          ”，发布成功后才能启用。
        </div>
      )}
    </>
  );
}
