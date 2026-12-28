import type { LoadedModel, Runtime, Release, Releases, Target } from "./types";

export function matchesModel(target: Target, release: Release, model?: LoadedModel) {
  if (
    !model?.path ||
    (model.target_type && model.target_type !== target) ||
    (release.target_type ?? "item") !== target
  )
    return false;
  const expected =
    release.runtime?.path ||
    (release.model && `/models/releases/${target}/${release.scene}/${release.version}/${release.model}`);
  return model.path === expected;
}

export function RuntimeStatus({
  target,
  runtime,
  releases,
}: {
  target: Target;
  runtime?: Runtime;
  releases?: Releases;
}) {
  const model = target === "item" ? runtime?.model : runtime?.user_model;
  const loaded = target === "item" ? runtime?.model_loaded : runtime?.user_model_loaded;
  const ready = runtime?.targets_ready?.[target] ?? runtime?.ready;
  const active = releases?.active;
  const pending = releases?.pending;
  const aligned = active && matchesModel(target, active, model);
  return (
    <>
      <section className="graph-status rank-status">
        <div>
          <span>最近发布记录</span>
          <strong>{active ? `${active.scene}/${active.version}` : releases ? "尚无发布记录" : "—"}</strong>
        </div>
        <div>
          <span>全局{target === "item" ? "物品排序" : "用户排序"} · 实际加载</span>
          <strong>
            {!runtime
              ? "—"
              : loaded
                ? `${model?.type?.toUpperCase() ?? "未知"} · ${model?.dim ?? "—"} 维 · ${model?.device ?? "—"}`
                : "模型未加载"}
          </strong>
        </div>
        <div>
          <span>目标状态</span>
          <strong>{!runtime ? "—" : loaded && ready ? "已加载 · 就绪" : "未就绪"}</strong>
        </div>
      </section>
      {pending && (
        <div className="ops-warning" role="status">
          部署结果待核对 · {pending.scene}/{pending.version}，请刷新状态后再操作。
        </div>
      )}
      {active && loaded && model?.path && !aligned && (
        <div className="ops-warning" role="status">
          实际加载路径与最近发布记录不同。请在部署或回滚前核对下方模型路径。
        </div>
      )}
      {loaded && model && (
        <div className="runtime-source">
          <strong>
            {model.path?.startsWith("/bootstrap-models/")
              ? "启动模型"
              : aligned
                ? "路径与发布记录一致"
                : "当前模型"}
          </strong>
          <code>{model.path}</code>
          <span>
            {model.feature_set} · 特征目录 v{model.catalog_version ?? "—"}
          </span>
        </div>
      )}
    </>
  );
}
