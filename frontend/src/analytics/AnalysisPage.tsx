import { t } from "../i18n";
import { Field } from "../shared/Controls";
import { api, errorMessage } from "../shared/api";
import { Notice, PageHeader, RefreshButton } from "../shared/Page";
import { useCallback, useEffect, useState } from "react";
import { isoDate, percent, dateError, type BusinessAnalytics } from "./metrics";
import { DailyReport } from "./DailyReport";

export default function AnalysisPage() {
  const [dateFrom, setDateFrom] = useState(isoDate(-6));
  const [dateTo, setDateTo] = useState(isoDate(0));
  const [scene, setScene] = useState("scene_0");
  const [data, setData] = useState<BusinessAnalytics | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(
    async (refresh = false) => {
      const invalid = dateError(dateFrom, dateTo);
      if (invalid) {
        setError(invalid);
        return;
      }
      setBusy(true);
      setError("");
      try {
        const params = new URLSearchParams({ date_from: dateFrom, date_to: dateTo });
        if (scene.trim()) params.set("scene", scene.trim());
        if (refresh) params.set("refresh", "true");
        setData(await api<BusinessAnalytics>(`/api/analytics/business?${params}`));
      } catch (reason) {
        setData(null);
        setError(errorMessage(reason, t("分析任务失败")));
      } finally {
        setBusy(false);
      }
    },
    [dateFrom, dateTo, scene],
  );

  useEffect(() => {
    void load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const summary = data?.summary;
  const changed =
    data && (data.date_from !== dateFrom || data.date_to !== dateTo || (data.scene ?? "") !== scene.trim());
  return (
    <main>
      <PageHeader
        eyebrow="BUSINESS ANALYTICS"
        title={t("数据分析大盘")}
        subtitle={t("基于 Hive 行为明细的流量、转化、商品活跃度与交易指标")}
      >
        <RefreshButton disabled={busy} onClick={() => void load(true)}>
          {t("强制刷新")}
        </RefreshButton>
      </PageHeader>
      <div className="ops-tools date-presets">
        <span>{t("按 UTC 日期选择查询范围")}</span>
        {[1, 7, 30].map((days) => (
          <button
            key={days}
            type="button"
            className="refresh"
            disabled={busy}
            onClick={() => {
              setDateFrom(isoDate(1 - days));
              setDateTo(isoDate(0));
              setError("");
            }}
          >
            {days === 1 ? t("今天") : t("近 {0} 天", days)}
          </button>
        ))}
      </div>
      <form
        className="panel analytics-filter"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) void load();
        }}
      >
        <Field label={t("开始日期")}>
          <input
            disabled={busy}
            required
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
          />
        </Field>
        <Field label={t("结束日期")}>
          <input
            disabled={busy}
            required
            type="date"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
          />
        </Field>
        <Field label={t("Scene（留空为全部）")}>
          <input
            disabled={busy}
            value={scene}
            onChange={(event) => setScene(event.target.value)}
            placeholder={t("全部 scene")}
          />
        </Field>
        <button className="primary" disabled={busy || !dateFrom || !dateTo} type="submit">
          {busy ? t("Spark 聚合中…") : t("查询")}
        </button>
      </form>
      <Notice error={error} />
      {data && (
        <div className="report-scope" role="status">
          <strong>{data.scene || t("全部场景")}</strong>
          <span>
            {data.date_from} → {data.date_to} · {data.cached ? t("缓存结果") : t("Spark 聚合")} {t("· 有记录的日期")}{" "}
            {data.daily.length} {t("天")}
          </span>
          {changed && <span className="issue">{t("查询条件已修改，下方仍为上次结果")}</span>}
          {busy && <span>{t("正在重新计算…")}</span>}
        </div>
      )}
      <section className="analytics-cards">
        <article>
          <span>PV_CTR</span>
          <strong>{summary ? percent(summary.pv_ctr, summary.exposes) : "—"}</strong>
          <small>
            {summary
              ? t("{0} 点击 / {1} 曝光", summary.clicks.toLocaleString(), summary.exposes.toLocaleString())
              : t("总点击数 / 总曝光数")}
          </small>
        </article>
        <article>
          <span>UV_CTR</span>
          <strong>{summary ? percent(summary.uv_ctr, summary.browsing_users) : "—"}</strong>
          <small>
            {summary
              ? t("{0} 点击用户 / {1} 浏览用户", summary.click_users.toLocaleString(), summary.browsing_users.toLocaleString())
              : t("点击用户 / 浏览用户")}
          </small>
        </article>
        <article>
          <span>PV_CVR</span>
          <strong>{summary ? percent(summary.pv_cvr, summary.clicks) : "—"}</strong>
          <small>
            {summary
              ? t("{0} 购买 / {1} 点击", summary.purchases.toLocaleString(), summary.clicks.toLocaleString())
              : t("购买次数 / 点击次数")}
          </small>
        </article>
        <article>
          <span>UV_CVR</span>
          <strong>{summary ? percent(summary.uv_cvr, summary.click_users) : "—"}</strong>
          <small>
            {summary
              ? t("{0} 购买用户 / {1} 点击用户", summary.purchase_users.toLocaleString(), summary.click_users.toLocaleString())
              : t("购买用户 / 点击用户")}
          </small>
        </article>
        <article>
          <span>{t("活跃物品")}</span>
          <strong>{summary ? summary.active_items.toLocaleString() : "—"}</strong>
          <small>{t("统计范围内产生过行为的去重商品数")}</small>
        </article>
        <article className="gmv">
          <span>GMV</span>
          <strong>
            {summary
              ? summary.gmv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
              : "—"}
          </strong>
          <small>
            {summary
              ? t("{0} 笔购买事件含有效数量和价格", summary.gmv_valid_orders.toLocaleString())
              : t("购买数量 × 购买价格")}
          </small>
        </article>
      </section>
      {data && <DailyReport data={data} />}
      <footer>
        {t("CTR 和 CVR 按行为总量计算，分母为 0 时显示 —。GMV 仅计入数量和单价均为非负数的购买事件。")}
      </footer>
    </main>
  );
}
