import { t } from "../i18n";
import { useEffect, useState } from "react";
import { errorMessage } from "../shared/api";
import { useConfirm } from "../shared/ConfirmDialog";
import { useResource } from "../shared/useResource";
import { models } from "./client";
import type { Catalog, Release, Releases, Run, Runtime, Target, Tab, Selection, Training } from "./types";

export function useModels(target: Target, tab: Tab) {
  const confirm = useConfirm();
  const [revision, setRevision] = useState(0);
  const [deploymentRevision, setDeploymentRevision] = useState(0);
  const [poll, setPoll] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const catalog = useResource<Catalog>(models.catalog, revision);
  const releases = useResource<Releases>(models.releases(target), revision + deploymentRevision);
  const runtime = useResource<Runtime>(models.runtime, revision + deploymentRevision);
  const runs = useResource<{ dag_runs: Run[] }>(models.runs, revision + poll);

  // Background refreshes only need run status. Read versions on entering deployment.
  useEffect(() => {
    if (tab === "deployment") setDeploymentRevision((n) => n + 1);
  }, [tab]);
  useEffect(() => {
    if (tab !== "training" || runs.loading) return;
    const timer = window.setTimeout(() => setPoll((n) => n + 1), 10000);
    return () => window.clearTimeout(timer);
  }, [tab, runs.loading]);
  useEffect(() => {
    setError("");
    setMessage("");
  }, [target]);

  function refresh() {
    setError("");
    setMessage("");
    setRevision((n) => n + 1);
  }

  async function execute(operation: () => Promise<string>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      setMessage(await operation());
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setBusy(false);
      // A timeout can leave a pending activation. Check the runtime without replaying the write.
      setRevision((n) => n + 1);
    }
  }

  function train(training: Training, selected: Selection) {
    return execute(async () => {
      const result = await models.train(target, training, selected);
      return t("训练已提交：{0}。完成后请到在线部署选择版本发布。", result.dag_run_id);
    });
  }

  async function deploy(release?: Release) {
    const chosen = release ?? releases.data?.rollback_target;
    if (!chosen) return;
    if ((chosen.target_type ?? "item") !== target) {
      setError(t("版本与当前排序目标不一致，请刷新后重试"));
      return;
    }
    const rollback = !release;
    if (
      !(await confirm({
        action: rollback ? t("回滚模型") : t("部署模型"),
        target: `${chosen.scene}/${chosen.version}`,
        description: t("本次操作将对全局{0}排序生效，替换当前模型。", target === "item" ? t("物品") : t("用户")),
        danger: rollback,
      }))
    )
      return;
    await execute(async () => {
      const result = await models.deploy(target, chosen, rollback);
      return t("{0}完成：{1}", rollback ? t("回滚") : t("部署"), result.active_version);
    });
  }

  const readError =
    tab === "deployment"
      ? releases.error || runtime.error
      : catalog.error || (tab === "training" ? runs.error : "");
  return {
    catalog: catalog.data,
    releases: releases.data,
    runtime: runtime.data,
    runs: runs.data?.dag_runs ?? [],
    busy: busy || (tab === "deployment" && (releases.loading || runtime.loading)),
    error: error || readError,
    message,
    refresh,
    train,
    deploy,
  };
}
