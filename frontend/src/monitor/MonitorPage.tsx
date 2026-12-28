import { PageHeader } from "../shared/Page";
export default function MonitorPage() {
  const grafanaUrl = "/grafana/d/openrec-rec-server-api/openrec-rec-server-api?orgId=1&kiosk";
  return (
    <main>
      <PageHeader
        eyebrow="OBSERVABILITY"
        title="监控大盘"
        subtitle="rec-server 推送与推荐接口的流量、延迟、错误和数据规模"
      >
        <a
          className="refresh monitor-link"
          href={grafanaUrl.replace("&kiosk", "")}
          target="_blank"
          rel="noreferrer"
        >
          在 Grafana 中打开 ↗
        </a>
      </PageHeader>
      <section className="monitor-summary">
        <article>
          <strong>Push API</strong>
          <span>Item / User / Event QPS、P95 延迟、错误和推送规模</span>
        </article>
        <article>
          <strong>Recommend API</strong>
          <span>QPS、P95 延迟、错误率和推荐结果规模</span>
        </article>
        <article>
          <strong>Data Source</strong>
          <span>Prometheus · 15 秒采集 · Grafana 10 秒刷新</span>
        </article>
      </section>
      <section className="panel monitor-panel">
        <iframe title="OpenRec rec-server API dashboard" src={grafanaUrl} />
      </section>
      <footer>OpenRec Console · Grafana dashboard backed by Prometheus metrics</footer>
    </main>
  );
}
