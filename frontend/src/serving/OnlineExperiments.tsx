import { t } from "../i18n";
import { PublicationHistory } from "../shared/PublicationHistory";
import { useState } from "react";
import { api, errorMessage } from "../shared/api";
import { useConfirm } from "../shared/ConfirmDialog";
import { Notice, PageHeader, RefreshButton } from "../shared/Page";
import { useResource } from "../shared/useResource";
import ServingGraphPage from "./ServingGraphPage";
import { PlanForm, RoutingPanel } from "./experiments/PlanForm";
import { Reports } from "./experiments/Reports";
import {
  key,
  names,
  root,
  stamp,
  type Catalog,
  type Definition,
  type Experiment,
  type Plan,
  type Routing,
} from "./experiments/types";
import "./experiments/styles.css";

const tabs = [t("实验管理"), t("路由与流量"), t("Runtime 方案"), t("效果报表")];
const buttons: Record<string, string[]> = {
  draft: ["start", "rename", "revise", "stop"],
  running: ["pause", "rename", "stop"],
  paused: ["start", "rename", "revise", "stop"],
  stopped: ["revise"],
  promoted: ["rollback"],
};

function differences(a: unknown, b: unknown, path = ""): string[] {
  if (a === b) return [];
  if (a && b && typeof a === "object" && typeof b === "object") {
    const x = a as Record<string, unknown>,
      y = b as Record<string, unknown>;
    return [...new Set([...Object.keys(x), ...Object.keys(y)])].flatMap((k) =>
      differences(x[k], y[k], path ? path + "." + k : k),
    );
  }
  return [path + "  " + JSON.stringify(a) + " → " + JSON.stringify(b)];
}

function Frozen({ id, revision }: { id: string; revision: string }) {
  const { data, error } = useResource<{
    plan: Plan;
    graphs: { a: unknown; b: unknown };
    definition: Definition;
  }>(root + "/" + id + "/revisions/" + revision);
  if (!data) return <Notice inline error={error} />;
  const diff = differences(data.graphs.a, data.graphs.b);
  const d = data.definition;
  return (
    <details className="ab-snapshot">
      <summary>
        r{revision} {t("· 方案与版本差异（")}{diff.length}）
      </summary>
      <p>
        {d.hypothesis} · {d.scene} {t("/ guess · 入组")} {d.trafficBps / 100}% · B {d.bWeightBps / 100}%
      </p>
      <p>
        {t("最少")} {d.hours} {t("小时 · 每组")} {d.minUsers} {t("人 · 最小提升")} {d.minLiftBps / 100} {t("个百分点 · P99 ≤")} {d.maxP99}{" "}
        ms
      </p>
      {(["a", "b"] as const).map((k) => (
        <p key={k}>
          {k.toUpperCase()} · {data.plan[k].runtime} @ {data.plan[k].version}
          <br />
          <code>{data.plan[k].checksum}</code>
        </p>
      ))}
      <pre>{diff.join("\n") || t("两组生效图相同")}</pre>
    </details>
  );
}

export default function OnlineExperiments() {
  const [tab, setTab] = useState(0);
  const [selected, select] = useState("");
  const [revision, rev] = useState("");
  const [edit, form] = useState("");
  const [refresh, reload] = useState(0);
  const [message, notify] = useState("");
  const [failure, fail] = useState("");
  const [busy, wait] = useState(false);
  const [actor, operator] = useState("");
  const [reason, explain] = useState("");
  const [sample, user] = useState("user_0");
  const [newName, rename] = useState("");
  const confirm = useConfirm();
  const { data, error, loading } = useResource<Catalog>(root, refresh);
  const sync = data?.replicaSync;
  const rows = data?.experiments ?? [];
  const row = rows.find((r) => r.plan.ab_id === selected) ?? rows[0];
  const id = row?.plan.ab_id;
  const version = revision || String(row?.plan.revision);
  const enabled = Object.keys(data?.runtimes ?? {}).filter((k) => data?.runtimes[k].enabled);
  const [retryKey, resetKey] = useState(key);
  function choose(value: string) {
    select(value);
    rev("");
    form("");
    fail("");
    notify("");
    explain("");
    rename("");
  }
  function switchTab(index: number) {
    if (tab === 2 || index === 2) reload((n) => n + 1);
    setTab(index);
    form("");
    fail("");
    notify("");
  }
  async function write(path: string, body: unknown, method: "POST" | "PUT" = "POST") {
    wait(true);
    fail("");
    notify("");
    try {
      const res = await api<{ ab_id?: string }>(path, { method, body });
      choose(res.ab_id || id);
      resetKey(key());
      notify(t("变更已确认"));
      reload((n) => n + 1);
    } catch (e) {
      fail(errorMessage(e));
    } finally {
      wait(false);
    }
  }
  async function change(action: string, definition?: Definition, batch?: string) {
    const target = row.plan.name + " · " + id;
    const who = actor.trim() || row.definition.owner;
    const details =
      action === "promote"
        ? t("我已核对两条数据流的输入水位及迟到数据。仅将当前作用域的流量转至 B，保留原兜底。")
        : action === "restore"
          ? t("将恢复所有已确认的生效计划，重新预热并校验图版本。")
          : action === "stop"
            ? t("结束后本修订不能重新启动，已返回列表可继续归因。")
            : action === "revise"
              ? t("保留原修订及报表，新修订从草稿开始。")
              : t("操作人 ") + who + " · " + (reason || names[action]);
    if (
      !(await confirm({
        action: names[action],
        target,
        description: details,
        danger: ["stop", "promote", "rollback"].includes(action),
      }))
    )
      return;
    await write(root + "/" + id + "/actions", {
      action,
      key: key(),
      actor: who,
      reason: reason || names[action],
      expectedRevision: row.plan.revision,
      expectedVersion: row.version,
      sampleUser: sample,
      definition,
      name: newName,
      reportId: batch,
      watermarkConfirmed: !!batch,
    });
  }
  async function route(r: Routing) {
    if (
      await confirm({
        action: t("保存路由"),
        target: r.defaultExperiment,
        description: t("更新物品推荐的人工参数和兜底方案。"),
      })
    )
      await write("/api/serving-graph/routing", r, "PUT");
  }
  const disabled = busy || loading;
  const live = rows.filter((r) => data?.active.includes(r.plan.ab_id));
  return (
    <main className="online">
      <PageHeader
        eyebrow="ONLINE EXPERIMENTS"
        title={t("在线AB实验")}
        subtitle={t("猜你喜欢 · 按用户稳定分流，按首次推荐列表评估点击效果")}
      >
        <RefreshButton disabled={disabled} onClick={() => reload((n) => n + 1)} />
      </PageHeader>
      <div className="ab-tabs">
        {tabs.map((t, i) => (
          <button key={t} disabled={busy} aria-pressed={tab === i} onClick={() => switchTab(i)}>
            {t}
          </button>
        ))}
      </div>
      <Notice error={failure || error} message={message} />
      {sync && (
        <div className={sync.matched === sync.total ? "ab-replicas" : "ab-warning"} role="status">
          {t("实验计划已同步至")} {sync.matched}/{sync.total} {t("个推荐实例")}
          {sync.unavailable > 0 && t("，其中 {0} 个实例无法连接", sync.unavailable)}
          {sync.matched < sync.total && t("。请刷新确认全部实例同步后再开始采样。")}
        </div>
      )}
      {data && !data.synced && (
        <div className="ab-warning">
          {t("服务端与已保存的计划不一致。检查实例及 Runtime 后，可在实验管理中恢复。")}
        </div>
      )}
      {row && tab !== 2 && !edit && (
        <div className="ab-picker">
          <label>
            {t("当前实验")}
            <select value={id} onChange={(e) => choose(e.target.value)}>
              {rows.map((r) => (
                <option key={r.plan.ab_id} value={r.plan.ab_id}>
                  {r.plan.name} · {r.plan.ab_id}
                </option>
              ))}
            </select>
          </label>
          {tab === 3 && (
            <label>
              {t("修订")}
              <select value={version} onChange={(e) => rev(e.target.value)}>
                {row.revisions.map((v) => (
                  <option value={v} key={v}>
                    r{v}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span>
            {names[row.state]} · r{row.plan.revision}
          </span>
        </div>
      )}
      {tab === 0 &&
        data &&
        (edit ? (
          <PlanForm
            initial={edit === "revise" ? row.definition : undefined}
            options={enabled}
            busy={disabled}
            cancel={() => form("")}
            save={(d) =>
              edit === "revise" ? change("revise", d) : write(root, { key: retryKey, definition: d })
            }
          />
        ) : (
          <>
            <section className="panel ab-box">
              <div className="actions">
                <h2>{t("实验列表 ·")} {live.length} {t("个生效")}</h2>
                <button
                  disabled={disabled}
                  className="primary"
                  onClick={() => {
                    form("create");
                    resetKey(key());
                  }}
                >
                  {t("创建实验")}
                </button>
              </div>
              {!row ? (
                <p>{t("暂无实验。可先使用同一 Runtime 做 A/A 校验，或进入 Runtime 方案发布第二份图。")}</p>
              ) : (
                <div className="ab-scroll">
                  <table>
                    <thead>
                      <tr>
                        {[t("实验"), t("状态"), t("场景"), t("入组率"), "A / B", t("版本")].map((t) => (
                          <th key={t}>{t}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(({ plan: p, definition: d, state }) => (
                        <tr key={p.ab_id} className={id === p.ab_id ? "current" : ""}>
                          <td>
                            <button className="ab-link" onClick={() => choose(p.ab_id)}>
                              {p.name}
                            </button>
                            <br />
                            <code>{p.ab_id}</code>
                          </td>
                          <td>
                            {names[state]}
                            {["running", "promoted"].includes(state) && !data.active.includes(p.ab_id)
                              ? t(" · 未生效")
                              : ""}
                          </td>
                          <td>{p.scene}</td>
                          <td>{d.trafficBps / 100}%</td>
                          <td>
                            {100 - d.bWeightBps / 100}% / {d.bWeightBps / 100}%
                          </td>
                          <td>r{p.revision}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            {row && (
              <section className="panel ab-box">
                <h2>
                  {row.plan.name} · {row.definition.owner}
                </h2>
                <p>{row.definition.hypothesis}</p>
                <p>
                  A · {row.plan.a.runtime}　 B · {row.plan.b.runtime}　 {t("开始于")} {stamp(row.started)}
                </p>
                <Frozen id={id} revision={String(row.plan.revision)} />
                <div className="ab-fields">
                  <label>
                    {t("操作人")}
                    <input
                      value={actor}
                      placeholder={row.definition.owner}
                      onChange={(e) => operator(e.target.value)}
                    />
                  </label>
                  <label>
                    {t("操作说明")}
                    <input
                      value={reason}
                      placeholder={t("默认记录操作名称")}
                      onChange={(e) => explain(e.target.value)}
                    />
                  </label>
                  <label>
                    {t("预热用户")}
                    <input value={sample} onChange={(e) => user(e.target.value)} />
                  </label>
                  {buttons[row.state].includes("rename") && (
                    <label>
                      {t("新名称")}
                      <input value={newName} onChange={(e) => rename(e.target.value)} />
                    </label>
                  )}
                </div>
                <div className="actions">
                  {buttons[row.state].map((action) => (
                    <button
                      key={action}
                      disabled={disabled || (action === "rename" && !newName.trim())}
                      onClick={() => (action === "revise" ? form("revise") : change(action))}
                    >
                      {names[action]}
                    </button>
                  ))}
                  {!data.synced && ["running", "promoted"].includes(row.state) && (
                    <button disabled={disabled} onClick={() => change("restore")}>
                      {t("恢复生效计划")}
                    </button>
                  )}
                </div>
                <details>
                  <summary>{t("变更记录 ·")} {row.audit.length}</summary>
                  {[...row.audit].reverse().map((a, i) => (
                    <p key={i}>
                      {stamp(a.at)} · r{a.revision} · {a.actor} · {names[a.action]} · {a.reason}
                    </p>
                  ))}
                </details>
              </section>
            )}
          </>
        ))}
      {tab === 1 && data && (
        <RoutingPanel
          key={id + refresh}
          row={row}
          routing={data.routing}
          options={enabled}
          busy={disabled}
          save={route}
        />
      )}
      {tab === 1 && <PublicationHistory key={refresh} kind="routing" resource="item" label={t("路由变更记录")} />}
      {tab === 2 && (
        <>
          {live.length > 0 && (
            <div className="panel ab-box">
              <b>{t("运行中引用的方案")}</b>
              {live.map(({ plan: p }) => (
                <p key={p.ab_id}>
                  {p.name} · r{p.revision}　A {p.a.runtime} @ {p.a.version}　B {p.b.runtime} @ {p.b.version}
                </p>
              ))}
            </div>
          )}
          <ServingGraphPage />
        </>
      )}
      {tab === 3 &&
        (row ? (
          <>
            <Frozen id={id} revision={version} />
            <Reports
              key={id + version}
              row={row}
              revision={version}
              rows={rows}
              promote={(batch) => change("promote", undefined, batch)}
            />
          </>
        ) : (
          <p>{t("创建实验后可查看报表。")}</p>
        ))}
    </main>
  );
}
