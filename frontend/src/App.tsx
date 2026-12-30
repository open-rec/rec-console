import { changeLanguage, locale, t } from "./i18n";
import { useMemo, useState } from "react";
import AirflowPage from "./airflow/AirflowPage";
import AnalysisPage from "./analytics/AnalysisPage";
import EntityQueryPage from "./entities/EntityQueryPage";
import ModelPage from "./model/ModelPage";
import MonitorPage from "./monitor/MonitorPage";
import RecallPage from "./recall/RecallPage";
import OnlineExperiments from "./serving/OnlineExperiments";
import { localizeCatalog, type Catalog } from "./shared/catalog";
import { ConfirmProvider } from "./shared/ConfirmDialog";
import { Notice, RefreshButton } from "./shared/Page";
import { useResource } from "./shared/useResource";

const modules = [
  { key: "recall", name: t("召回索引"), icon: "⌁", Page: RecallPage },
  { key: "entities", name: t("实体排查"), icon: "◎", Page: EntityQueryPage },
  { key: "serving", name: t("在线AB实验"), icon: "⌘", Page: OnlineExperiments },
  { key: "airflow", name: t("Airflow 自动化"), icon: "⇢", Page: AirflowPage },
  { key: "monitor", name: t("监控大盘"), icon: "◫", Page: MonitorPage },
  { key: "analytics", name: t("数据分析"), icon: "▥", Page: AnalysisPage },
  { key: "model", name: t("排序模型"), icon: "◇", Page: ModelPage },
] as const;

type ModuleKey = (typeof modules)[number]["key"];
type ConsoleConfig = {
  mode: "cluster" | "standalone";
  catalog?: Catalog;
  features: Record<ModuleKey | "dag", boolean>;
};

export default function App() {
  const [refresh, setRefresh] = useState(0);
  const { data: config, error } = useResource<ConsoleConfig>("/api/config", refresh);
  if (error)
    return (
      <main>
        <Notice error={error} />
        <RefreshButton onClick={() => setRefresh((n) => n + 1)}>{t("重试")}</RefreshButton>
      </main>
    );
  if (!config) return <main className="empty">{t("正在加载控制台…")}</main>;
  return <ConsoleShell config={config} />;
}

export function ConsoleShell({ config }: { config: ConsoleConfig }) {
  const [page, setPage] = useState<ModuleKey | undefined>(() =>
    typeof window === "undefined" ? undefined : window.history.state?.languagePage,
  );
  const catalog = useMemo(() => config.catalog?.version === 1 ? localizeCatalog(config.catalog) : undefined, [config.catalog]);
  const available = modules.filter((item) => config.features[item.key]);
  const current = available.find((item) => item.key === page) ?? available[0];
  if (!current) return <main className="empty">{t("当前部署没有启用可用模块")}</main>;

  return (
    <ConfirmProvider>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-mark">O</span>
            <span>OpenRec</span>
          </div>
          <p className="eyebrow">CONTROL PLANE</p>
          <button type="button" className="language-switch" onClick={() => changeLanguage(current.key)} lang={locale === "en" ? "zh-CN" : "en"}>
            {locale === "en" ? "简体中文" : "English"}
          </button>
          <nav>
            {modules.map(({ name, key, icon }) => {
              const enabled = config.features[key];
              return (
                <button
                  key={key}
                  aria-disabled={!enabled}
                  className={`nav-item${current.key === key ? " active" : ""}${enabled ? "" : " disabled"}`}
                  onClick={() => {
                    if (enabled) setPage(key);
                  }}
                >
                  <span className="nav-icon">{icon}</span>
                  <span>{name}</span>
                  <small>{enabled ? t("已启用") : t("已禁用")}</small>
                  {!enabled && (
                    <span className="nav-tooltip" role="tooltip">
                      {t("此功能仅供cluster模式使用")}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
          <div className="sidebar-foot">
            <span className="pulse" /> {config.mode} mode
          </div>
        </aside>
        {current.key === "airflow" || current.key === "recall" ? (
          catalog?.version === 1 ? (
            <current.Page catalog={catalog} canConfigure={config.features.dag} />
          ) : (
            <main>
              <Notice error={t("工作流目录不可用，请检查控制台前后端版本。")} />
            </main>
          )
        ) : (
          <current.Page />
        )}
      </div>
    </ConfirmProvider>
  );
}
