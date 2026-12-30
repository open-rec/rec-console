import { t } from "../i18n";
import { useEffect, useState } from "react";
import { Notice, PageHeader, RefreshButton } from "../shared/Page";
import { useResource } from "../shared/useResource";
import { metricsUrl, snapshot, type Metrics } from "./metrics";

function LiveSummary() {
  const [revision, setRevision] = useState(0);
  const { data, loading, error } = useResource<Metrics>(metricsUrl, revision);
  useEffect(() => {
    if (loading) return;
    const timer = window.setTimeout(() => setRevision((n) => n + 1), 30000);
    return () => window.clearTimeout(timer);
  }, [loading]);
  const stats = snapshot(data?.data?.result ?? []);
  const unavailable = error || (data && !stats.jobs.length ? t("Prometheus 未返回采集目标") : "");
  return (
    <section className="panel monitor-live">
      <div className="panel-title">
        <span>{t("全局 API · 近 5 分钟")}</span>
        <small>{stats.time && `${stats.time} · `}{t("每 30 秒更新 · 无样本显示 —")}</small>
        <RefreshButton onClick={() => setRevision((n) => n + 1)} disabled={loading}>
          {t("刷新摘要")}
        </RefreshButton>
      </div>
      {unavailable && <Notice inline error={t("监控摘要暂不可用，{0}。仍可查看下方 Grafana。", unavailable)} />}
      <div className="live-values">
        {stats.cards.map(([label, value, unit]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value ?? "—"}</strong>
            {value && unit && <small>{unit}</small>}
          </div>
        ))}
      </div>
      {!!stats.jobs.length && (
        <div className="scrape-status">
          <span>{t("Prometheus 采集成功 / 目标数")}</span>
          {stats.jobs.map(({ job, up, count }) => (
            <span key={job} className={up === count ? "ok" : "issue"}>
              {job} {up ?? "—"}/{count ?? "—"}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

export default function MonitorPage() {
  const [range, setRange] = useState("1h");
  const grafanaUrl = `/grafana/d/openrec-rec-server-api/openrec-rec-server-api?orgId=1&from=now-${range}&to=now`;
  return (
    <main>
      <PageHeader eyebrow="OBSERVABILITY" title={t("监控大盘")} subtitle={t("在线请求、推荐质量与依赖组件的运行指标")}>
        <a className="refresh monitor-link" href={grafanaUrl} target="_blank" rel="noreferrer">
          {t("在 Grafana 中打开 ↗")}
        </a>
      </PageHeader>
      <LiveSummary />
      <div className="ops-tools dashboard-range">
        <span>{t("Grafana 趋势 · AB 标签对应 Runtime，实验分组效果见「在线AB实验」")}</span>
        <select aria-label={t("大盘时间范围")} value={range} onChange={(e) => setRange(e.target.value)}>
          <option value="15m">{t("近 15 分钟")}</option>
          <option value="1h">{t("近 1 小时")}</option>
          <option value="6h">{t("近 6 小时")}</option>
          <option value="24h">{t("近 24 小时")}</option>
        </select>
      </div>
      <section className="panel monitor-panel">
        <iframe title="OpenRec rec-server API dashboard" src={grafanaUrl + "&kiosk"} />
      </section>
    </main>
  );
}
