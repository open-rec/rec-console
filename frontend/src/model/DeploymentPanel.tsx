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
  return (
    <>
      <section className="graph-status">
        <div>
          <span>发布记录</span>
          <strong>
            {releases?.pending
              ? `待核对 ${releases.pending.scene}/${releases.pending.version}`
              : releases?.active
                ? `${releases.active.scene}/${releases.active_version}`
                : "尚无发布记录"}
          </strong>
        </div>
        <div>
          <span>生效范围</span>
          <strong>全局 {target === "item" ? "物品排序" : "用户排序"}</strong>
        </div>
        <div>
          <span>实际运行状态</span>
          <strong>
            {runtime
              ? (target === "item" ? runtime.model_loaded : runtime.user_model_loaded)
                ? runtime.ready
                  ? "已加载 · 就绪"
                  : "已加载 · 未就绪"
                : "模型未加载"
              : "无法获取"}
          </strong>
        </div>
      </section>
      <section className="panel model-releases">
        <div className="panel-title">
          <span>已训练版本</span>
          <button disabled={!releases?.rollback_target || busy} onClick={() => void deploy()}>
            {releases?.rollback_target
              ? `回滚到 ${releases.rollback_target.scene}/${releases.rollback_target.version}`
              : "暂无可回滚版本"}
          </button>
        </div>
        <div className="model-version-list">
          {releases?.releases.map((release) => {
            const active =
              (target === "item" ? runtime?.model : runtime?.user_model)?.path?.includes(
                `/${release.scene}/${release.version}/`,
              ) || false;
            return (
              <article key={`${release.scene}/${release.version}`} className={active ? "active" : ""}>
                <div className="model-version-title">
                  <strong>
                    {release.scene}/{release.version}
                  </strong>
                  <span>
                    {release.model_type.toUpperCase()} · AUC {release.metrics?.auc?.toFixed(4) ?? "—"} · 样本{" "}
                    {release.metrics?.samples ?? "—"} · 维度 {release.input_dim ?? "—"}
                  </span>
                  <button
                    disabled={
                      busy ||
                      active ||
                      !release.gate?.passed ||
                      (!!releases.pending &&
                        (release.scene !== releases.pending.scene || release.version !== releases.pending.version))
                    }
                    onClick={() => void deploy(release)}
                  >
                    {active ? "当前部署" : "部署此版本"}
                  </button>
                </div>
                <details>
                  <summary>查看固定特征与训练配置</summary>
                  {release.feature_selection ? (
                    <>
                      {featureRoles.map((role) => (
                        <p key={role}>
                          <b>{roleLabels[role]}：</b>
                          {(release.feature_selection![role] || []).join("、")}
                        </p>
                      ))}
                      <button onClick={() => copy(release)}>复制特征配置并重新训练</button>
                    </>
                  ) : (
                    <p>历史版本未记录可复制的特征清单，保留原编码产物。</p>
                  )}
                  <pre>{JSON.stringify(release.training_config || {}, null, 2)}</pre>
                </details>
              </article>
            );
          })}
          {releases?.releases.length === 0 && <div className="empty">训练评估通过后，版本将在这里显示。</div>}
        </div>
      </section>
    </>
  );
}
