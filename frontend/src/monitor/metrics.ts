import { t } from "../i18n";
// Use the provisioned Grafana datasource through the same-origin console proxy.
const queries = {
  recommend: 'sum(rate(openrec_api_requests_total{api="recommend"}[5m]))',
  push: 'sum(rate(openrec_api_requests_total{api="push"}[5m]))',
  p95: 'histogram_quantile(0.95, sum by (le) (rate(openrec_api_latency_seconds_bucket{api="recommend"}[5m]))) * 1000',
  empty:
    'sum(rate(openrec_recommend_result_items_bucket{le="0.5"}[5m])) / sum(rate(openrec_recommend_result_items_count[5m]))',
  targets: "count by (job) (up)",
  scraped: "sum by (job) (up)",
};

type Series = { metric: { summary: keyof typeof queries; job?: string }; value: [number, string] };
export type Metrics = { status: string; data: { result: Series[] } };
const query = Object.entries(queries)
  .map(([name, expr]) => `label_replace((${expr}), "summary", "${name}", "", "")`)
  .join(" or ");
export const metricsUrl =
  "/grafana/api/datasources/proxy/uid/prometheus/api/v1/query?" + new URLSearchParams({ query });

export function snapshot(rows: Series[]) {
  function value(key: keyof typeof queries, job?: string) {
    const row = rows.find((r) => r.metric.summary === key && r.metric.job === job);
    const n = Number(row?.value[1]);
    return Number.isFinite(n) ? n : undefined;
  }
  const jobs = rows
    .filter((r) => r.metric.summary === "targets" && r.metric.job)
    .map(({ metric: { job } }) => ({ job, up: value("scraped", job), count: value("targets", job) }))
    .sort((a, b) => String(a.job).localeCompare(String(b.job)));
  const empty = value("empty");
  return {
    time: rows.length ? new Date(rows[0].value[0] * 1000).toLocaleTimeString() : "",
    jobs,
    cards: [
      [t("推荐 QPS"), value("recommend")?.toFixed(2)],
      [t("推送 QPS"), value("push")?.toFixed(2)],
      [t("推荐 P95"), value("p95")?.toFixed(1), "ms"],
      [t("推荐空列表率"), empty === undefined ? undefined : (empty * 100).toFixed(2), "%"],
    ],
  };
}
