import { t } from "../i18n";
type BusinessSummary = {
  exposes: number;
  clicks: number;
  purchases: number;
  browsing_users: number;
  click_users: number;
  purchase_users: number;
  active_items: number;
  gmv: number;
  gmv_valid_orders: number;
  pv_ctr: number;
  uv_ctr: number;
  pv_cvr: number;
  uv_cvr: number;
};
export type DailyMetric = {
  dt: string;
  exposes: number;
  clicks: number;
  purchases: number;
  active_items: number;
  gmv: number;
  pv_ctr: number;
  pv_cvr: number;
};
export type BusinessAnalytics = {
  date_from: string;
  date_to: string;
  scene: string | null;
  summary: BusinessSummary;
  daily: DailyMetric[];
  gmv_schema: string;
  cached: boolean;
};

export function isoDate(offset: number, now = new Date()) {
  return new Date(now.getTime() + offset * 86400000).toISOString().slice(0, 10);
}

export function dateError(start: string, end: string) {
  if (!start || !end) return t("请填写开始和结束日期");
  if (start > end) return t("开始日期不能晚于结束日期");
  if (Date.parse(end) - Date.parse(start) > 366 * 86400000) return t("起止日期间隔不能超过 366 天");
  return "";
}

export function percent(value: number, denominator: number) {
  return denominator > 0 ? `${(value * 100).toFixed(2)}%` : "—";
}

export function dailyCsv(rows: DailyMetric[]) {
  return [
    "dt,exposes,clicks,purchases,active_items,gmv,pv_ctr,pv_cvr",
    ...rows.map((r) =>
      [
        r.dt,
        r.exposes,
        r.clicks,
        r.purchases,
        r.active_items,
        r.gmv,
        r.exposes ? r.pv_ctr : "",
        r.clicks ? r.pv_cvr : "",
      ].join(","),
    ),
  ].join("\r\n");
}
