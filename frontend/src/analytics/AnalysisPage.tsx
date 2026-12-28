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
        setError(errorMessage(reason, "分析任务失败"));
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
        title="数据分析大盘"
        subtitle="基于 Hive 行为明细的流量、转化、商品活跃度与交易指标"
      >
        <RefreshButton disabled={busy} onClick={() => void load(true)}>
          强制刷新
        </RefreshButton>
      </PageHeader>
      <div className="ops-tools date-presets">
        <span>按 UTC 日期选择查询范围</span>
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
            {days === 1 ? "今天" : `近 ${days} 天`}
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
        <Field label="开始日期">
          <input
            disabled={busy}
            required
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
          />
        </Field>
        <Field label="结束日期">
          <input
            disabled={busy}
            required
            type="date"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
          />
        </Field>
        <Field label="Scene（留空为全部）">
          <input
            disabled={busy}
            value={scene}
            onChange={(event) => setScene(event.target.value)}
            placeholder="全部 scene"
          />
        </Field>
        <button className="primary" disabled={busy || !dateFrom || !dateTo} type="submit">
          {busy ? "Spark 聚合中…" : "查询"}
        </button>
      </form>
      <Notice error={error} />
      {data && (
        <div className="report-scope" role="status">
          <strong>{data.scene || "全部场景"}</strong>
          <span>
            {data.date_from} → {data.date_to} · {data.cached ? "缓存结果" : "Spark 聚合"} · 有记录的日期{" "}
            {data.daily.length} 天
          </span>
          {changed && <span className="issue">查询条件已修改，下方仍为上次结果</span>}
          {busy && <span>正在重新计算…</span>}
        </div>
      )}
      <section className="analytics-cards">
        <article>
          <span>PV_CTR</span>
          <strong>{summary ? percent(summary.pv_ctr, summary.exposes) : "—"}</strong>
          <small>
            {summary
              ? `${summary.clicks.toLocaleString()} 点击 / ${summary.exposes.toLocaleString()} 曝光`
              : "总点击数 / 总曝光数"}
          </small>
        </article>
        <article>
          <span>UV_CTR</span>
          <strong>{summary ? percent(summary.uv_ctr, summary.browsing_users) : "—"}</strong>
          <small>
            {summary
              ? `${summary.click_users.toLocaleString()} 点击用户 / ${summary.browsing_users.toLocaleString()} 浏览用户`
              : "点击用户 / 浏览用户"}
          </small>
        </article>
        <article>
          <span>PV_CVR</span>
          <strong>{summary ? percent(summary.pv_cvr, summary.clicks) : "—"}</strong>
          <small>
            {summary
              ? `${summary.purchases.toLocaleString()} 购买 / ${summary.clicks.toLocaleString()} 点击`
              : "购买次数 / 点击次数"}
          </small>
        </article>
        <article>
          <span>UV_CVR</span>
          <strong>{summary ? percent(summary.uv_cvr, summary.click_users) : "—"}</strong>
          <small>
            {summary
              ? `${summary.purchase_users.toLocaleString()} 购买用户 / ${summary.click_users.toLocaleString()} 点击用户`
              : "购买用户 / 点击用户"}
          </small>
        </article>
        <article>
          <span>活跃物品</span>
          <strong>{summary ? summary.active_items.toLocaleString() : "—"}</strong>
          <small>统计范围内产生过行为的去重商品数</small>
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
              ? `${summary.gmv_valid_orders.toLocaleString()} 笔购买事件含有效数量和价格`
              : "购买数量 × 购买价格"}
          </small>
        </article>
      </section>
      {data && <DailyReport data={data} />}
      <footer>
        CTR 和 CVR 按行为总量计算，分母为 0 时显示 —。GMV 仅计入数量和单价均为非负数的购买事件。
      </footer>
    </main>
  );
}
