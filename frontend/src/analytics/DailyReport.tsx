import { t } from "../i18n";
import { useState } from "react";
import { DataTable } from "../shared/Controls";
import { dailyCsv, percent, type BusinessAnalytics } from "./metrics";

function download(data: BusinessAnalytics) {
  const blob = new Blob([dailyCsv(data.daily)], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.download = `openrec-${data.scene || "all"}-${data.date_from}-${data.date_to}.csv`;
  link.href = URL.createObjectURL(blob);
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function DailyReport({ data }: { data: BusinessAnalytics }) {
  const [tab, setTab] = useState<"traffic" | "orders" | "table">("traffic");
  const rows = data.daily;
  const [base, action] =
    tab === "traffic" ? (["exposes", "clicks"] as const) : (["clicks", "purchases"] as const);
  const maximum = Math.max(1, ...rows.flatMap((row) => [row[base], row[action]]));
  return (
    <section className="panel analytics-trend">
      <div className="panel-title">
        <div className="view-toggle">
          {(
            [
              ["traffic", t("曝光与点击")],
              ["orders", t("点击与购买")],
              ["table", t("每日明细")],
            ] as const
          ).map(([key, label]) => (
            <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </div>
        <button className="refresh" disabled={!rows.length} onClick={() => download(data)}>
          {t("导出每日 CSV")}
        </button>
      </div>
      {!rows.length ? (
        <div className="empty">{t("该范围内没有行为数据")}</div>
      ) : tab === "table" ? (
        <DataTable
          label={t("每日指标")}
          columns={[t("日期 (UTC)"), t("曝光"), t("点击"), t("购买"), t("活跃物品"), "GMV", "PV CTR", "PV CVR"]}
        >
          {rows.map((r) => (
            <tr key={r.dt}>
              <td>{r.dt}</td>
              {[r.exposes, r.clicks, r.purchases, r.active_items].map((n, i) => (
                <td key={i}>{n.toLocaleString()}</td>
              ))}
              <td>{r.gmv.toFixed(2)}</td>
              <td>{percent(r.pv_ctr, r.exposes)}</td>
              <td>{percent(r.pv_cvr, r.clicks)}</td>
            </tr>
          ))}
        </DataTable>
      ) : (
        <>
          <div className="trend-list">
            {rows.map((row) => (
              <div className="trend-row" key={row.dt}>
                <code>{row.dt}</code>
                <div className="trend-bars" aria-hidden="true">
                  <i style={{ width: `${(100 * row[base]) / maximum}%` }} />
                  <b style={{ width: `${(100 * row[action]) / maximum}%` }} />
                </div>
                <span>
                  {row[base].toLocaleString()} / {row[action].toLocaleString()}
                </span>
                <strong>{percent(tab === "traffic" ? row.pv_ctr : row.pv_cvr, row[base])}</strong>
              </div>
            ))}
          </div>
          <div className="trend-legend">
            <span>
              <i />
              {tab === "traffic" ? t("曝光") : t("点击")}
            </span>
            <span>
              <b />
              {tab === "traffic" ? t("点击") : t("购买")}
            </span>
            <em>{tab === "traffic" ? t("PV CTR · 点击 / 曝光") : t("PV CVR · 购买 / 点击")}</em>
          </div>
        </>
      )}
    </section>
  );
}
