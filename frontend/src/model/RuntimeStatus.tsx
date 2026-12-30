import { t } from "../i18n";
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
  if (release.digests && model.digests &&
      (release.digests.model !== model.digests.model || release.digests.feature !== model.digests.feature))
    return false;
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
  const sync = runtime?.model_runtime;
  const current = sync?.current?.[target] ?? 0;
  const desired = sync?.desired?.[target] ?? 0;
  const unavailable = sync?.unavailable_targets?.includes(target);
  const pending = releases?.pending;
  const aligned = active && matchesModel(target, active, model);
  return (
    <>
      <section className="graph-status rank-status">
        <div>
          <span>{t("最近发布记录")}</span>
          <strong>{active ? `${active.scene}/${active.version}` : releases ? t("尚无发布记录") : "—"}</strong>
        </div>
        <div>
          <span>{t("全局")}{target === "item" ? t("物品排序") : t("用户排序")} {t("· 实际加载")}</span>
          <strong>
            {!runtime
              ? "—"
              : loaded
                ? t("{0} · {1} 维 · {2}", model?.type?.toUpperCase() ?? t("未知"), model?.dim ?? "—", model?.device ?? "—")
                : t("模型未加载")}
          </strong>
        </div>
        <div>
          <span>{t("目标状态")}</span>
          <strong>{!runtime ? "—" : loaded && ready ? t("已加载 · 就绪") : t("未就绪")}</strong>
        </div>
      </section>
      {sync?.managed && (
        <div className="replica-list" role="status">
          <span className={current > 0 && current === desired && !unavailable ? "in-sync" : ""}>
            {t("当前响应实例 ·")} {unavailable ? t("存储不可用") : !desired ? t("尚无共享版本") : current === desired ? t("已同步") : t("待同步")}
            {current > 0 || desired > 0 ? ` · r${current} / r${desired}` : ""}
            {sync.source?.[target] && ` · ${sync.source[target]}`}
          </span>
        </div>
      )}
      {pending && (
        <div className="ops-warning" role="status">
          {t("部署结果待核对 ·")} {pending.scene}/{pending.version}{t("，请刷新状态后再操作。")}
        </div>
      )}
      {active && loaded && model?.path && !aligned && (
        <div className="ops-warning" role="status">
          {t("实际加载的模型与最近发布记录不同。请在部署或回滚前核对模型路径和文件摘要。")}
        </div>
      )}
      {loaded && model && (
        <div className="runtime-source">
          <strong>
            {model.path?.startsWith("/bootstrap-models/")
              ? t("启动模型")
              : aligned
                ? t("路径与发布记录一致")
                : t("当前模型")}
          </strong>
          <code>{model.path}</code>
          <span>
            {model.feature_set} {t("· 特征目录 v")}{model.catalog_version ?? "—"}
          </span>
        </div>
      )}
    </>
  );
}
