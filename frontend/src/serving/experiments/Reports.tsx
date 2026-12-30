import { t, message } from "../../i18n";
import { useState } from "react";
import { useResource } from "../../shared/useResource";
import { Notice } from "../../shared/Page";
import { api, errorMessage } from "../../shared/api";
import { root, stamp, type Report, type Experiment } from "./types";

function percent(value: number | null) {
  return value == null ? "—" : (100 * value).toFixed(2) + "%";
}
const ratio = (n: number, d: number) => percent(d ? n / d : null);
const points = (n: number | null) => (n == null ? "—" : (100 * n).toFixed(2) + " pp");

function Summary({ report: r }: { report: Report }) {
  const metrics: [string, (g: Record<string, number>) => number | string][] = [
    [t("入组用户"), (g) => g.users],
    [t("首列表点击用户"), (g) => g.converters],
    [t("首列表点击用户率"), (g) => ratio(g.converters, g.users)],
    [t("推荐请求"), (g) => g.requests],
    [t("有效曝光卡片"), (g) => g.cards],
    [t("点击卡片"), (g) => g.clicked],
    [t("卡片 CTR"), (g) => ratio(g.clicked, g.cards)],
    [t("负反馈卡片"), (g) => g.dislikes],
    [t("曝光物品数"), (g) => g.items],
    ["P99 · ms", (g) => (g.requests ? g.p99 : "—")],
    [t("错误 / 空列表"), (g) => g.errors + " / " + g.empty],
    [t("超时 / 降级"), (g) => g.timedOut + " / " + g.degraded],
    [t("缺失终态 / 跨组"), (g) => g.missing + " / " + g.overlap],
    [t("归因异常"), (g) => g.invalid],
  ];
  return (
    <>
      <h2>
        {r.plan.name} · r{r.plan.revision}
      </h2>
      <p>
        {r.cluster ? "Cluster · Spark" : t("Standalone · 本地诊断")} {t("· 计算于")} {stamp(r.asOf)}
      </p>
      <p>
        {r.plan.scene} / guess ·{" "}
        {r.definition.attribute ? r.definition.attribute + " = " + r.definition.value : t("所有用户")} {t("· 入组")}{" "}
        {r.definition.trafficBps / 100}% · B {r.definition.bWeightBps / 100}%
      </p>
      <p>
        {stamp(r.started)} {t("至")} {r.stopped ? stamp(r.stopped) : t("统计时刻")}
      </p>
      <table>
        <thead>
          <tr>
            <th>{t("指标")}</th>
            <th>A</th>
            <th>B</th>
          </tr>
        </thead>
        <tbody>
          {metrics.map(([label, value]) => (
            <tr key={label}>
              <td>{label}</td>
              {["A", "B"].map((k) => (
                <td key={k}>{value(r.groups[k])}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <b>B − A　{points(r.delta)}</b>　{t("95% 区间")} {r.interval?.map(points).join(t(" 至 ")) || "—"}
      </p>
      <p>
        {t("分组比例检验 p =")} {r.srm?.toPrecision(3) ?? "—"} {t("· 丢失记录")} {r.lost}
      </p>
      {r.blockers.length ? (
        <div className="ab-warning">
          <strong>{t("暂不可推广")}</strong>
          <ul>
            {r.blockers.map((b) => (
              <li key={b}>{message(b)}</li>
            ))}
          </ul>
        </div>
      ) : (
        <strong>{t("符合报表条件，等待人工复核")}</strong>
      )}
    </>
  );
}

function Column({
  id,
  revision,
  canPromote,
  onPromote,
}: {
  id: string;
  revision: string;
  canPromote: boolean;
  onPromote?: (id: string) => void;
}) {
  const path = root + "/" + id + "/reports?revision=" + revision;
  const [batch, choose] = useState("latest");
  const [refresh, set] = useState(0);
  const [busy, wait] = useState(false);
  const [failure, fail] = useState("");
  const { data, error, loading } = useResource<{ report: Report | null; batches: string[] }>(
    path + "&report_id=" + batch,
    refresh,
  );
  async function compute() {
    wait(true);
    fail("");
    try {
      await api(path, { method: "POST" });
      choose("latest");
      set((n) => n + 1);
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      wait(false);
    }
  }
  const r = data?.report;
  return (
    <section className="panel ab-box">
      <div className="actions">
        <select aria-label={t("报表批次")} value={batch} onChange={(e) => choose(e.target.value)}>
          <option value="latest">{t("最新报表")}</option>
          {data?.batches.map((b) => (
            <option key={b} value={b}>
              {stamp(Number(b.split("-")[1]))}
            </option>
          ))}
        </select>
        <button disabled={busy || loading} onClick={compute}>
          {busy ? t("正在计算…") : t("计算报表")}
        </button>
      </div>
      <Notice inline error={failure || error} />
      {r ? (
        <>
          <Summary report={r} />
          {onPromote && canPromote && batch === "latest" && !r.blockers.length && (
            <button className="primary" disabled={busy || loading} onClick={() => onPromote(r.id)}>
              {t("复核水位并推广 B 组")}
            </button>
          )}
        </>
      ) : (
        !loading && <p>{t("暂无报表。启动实验并接入曝光与点击后，可按需计算。")}</p>
      )}
    </section>
  );
}

export function Reports({
  row,
  revision,
  rows,
  promote,
}: {
  row: Experiment;
  revision: string;
  rows: Experiment[];
  promote: (batch: string) => void;
}) {
  const [other, set] = useState("");
  const [id, rev] = other.split("/");
  const active = row.plan.ab_id + "/" + revision;
  return (
    <>
      <div className="panel ab-box">
        <label>
          {t("并排查看")}
          <select value={other} onChange={(e) => set(e.target.value)}>
            <option value="">{t("仅当前修订")}</option>
            {rows.flatMap((r) =>
              r.revisions.map((v) => {
                const value = r.plan.ab_id + "/" + v;
                return value === active ? null : (
                  <option key={value} value={value}>
                    {r.plan.name} · r{v} · {r.plan.ab_id}
                  </option>
                );
              }),
            )}
          </select>
        </label>
        <p>
          {t("首列表点击用户率以首次分配的全部用户为分母。曝光需在返回后 5 分钟内，点击需在曝光后 30 分钟内。跨实验和跨修订只做描述性比较。")}
        </p>
      </div>
      <div className="ab-columns">
        <Column
          key={active}
          id={row.plan.ab_id}
          revision={revision}
          canPromote={row.state === "stopped" && revision === String(row.plan.revision)}
          onPromote={promote}
        />
        {other && <Column id={id} revision={rev} key={other} canPromote={false} />}
      </div>
    </>
  );
}
