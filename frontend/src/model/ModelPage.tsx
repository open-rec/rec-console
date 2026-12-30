import { t } from "../i18n";
import { useState } from "react";
import { Notice, PageHeader, RefreshButton } from "../shared/Page";
import { FeatureCatalog } from "./FeatureCatalog";
import { TrainingForm } from "./TrainingForm";
import { TrainingRuns } from "./TrainingRuns";
import { DeploymentPanel } from "./DeploymentPanel";
import { useModels } from "./useModels";
import { useTrainingDraft } from "./useTrainingDraft";
import type { Tab, Target } from "./types";

export default function ModelPage() {
  const [tab, setTab] = useState<Tab>("training");
  const [target, setTarget] = useState<Target>("item");
  const [query, setQuery] = useState("");
  const { catalog, runs, runtime, releases, busy, error, message, refresh, deploy, train } = useModels(
    target,
    tab,
  );
  const draft = useTrainingDraft(target, catalog);
  return (
    <main>
      <PageHeader eyebrow="MODEL LIFECYCLE" title={t("排序模型")} subtitle={t("共享特征 · 离线训练 · 版本化在线部署")}>
        <div className="actions">
          <select
            aria-label={t("排序目标")}
            disabled={busy}
            value={target}
            onChange={(event) => setTarget(event.target.value as Target)}
          >
            <option value="item">{t("物品排序")}</option>
            <option value="user">{t("用户排序")}</option>
          </select>
          <RefreshButton onClick={refresh} disabled={busy}>
            {t("刷新")}
          </RefreshButton>
        </div>
      </PageHeader>
      <div className="model-tabs">
        {(
          [
            ["features", t("全局特征中心")],
            ["training", t("离线训练")],
            ["deployment", t("在线部署")],
          ] as const
        ).map(([value, label]) => (
          <button key={value} className={tab === value ? "selected" : ""} onClick={() => setTab(value)}>
            {label}
          </button>
        ))}
      </div>
      <Notice error={error} message={message} />

      {tab === "features" && <FeatureCatalog catalog={catalog} query={query} setQuery={setQuery} />}
      {tab === "training" && (
        <>
          <TrainingForm catalog={catalog} draft={draft} busy={busy} train={train} />
          <TrainingRuns runs={runs} target={target} />
        </>
      )}
      {tab === "deployment" && (
        <DeploymentPanel
          key={target}
          target={target}
          runtime={runtime}
          releases={releases}
          busy={busy}
          deploy={deploy}
          copy={(release) => {
            draft.copy(release);
            setTab("training");
          }}
        />
      )}
      <footer>{t("OpenRec Console · 特征开发与验证完成后才能进入模型训练和部署")}</footer>
    </main>
  );
}
