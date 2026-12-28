import { useConfirm } from "../shared/ConfirmDialog";
import { api, errorMessage } from "../shared/api";
import { Notice, PageHeader, RefreshButton } from "../shared/Page";
import { useState } from "react";
import type { Catalog, Group, Limits, Workflow } from "../shared/catalog";
import { DagDefinition, DagRuns } from "./DagActivity";
import DagConfigEditor from "./DagConfigEditor";
import { useResource } from "../shared/useResource";
import "./airflow.css";

type AirflowDag = { dag_id: string; is_paused: boolean; timetable_summary?: string; description?: string };

function groupWorkflows(groups: Group[], dags: Map<string, AirflowDag>, canConfigure: boolean): Group[] {
  const known = new Set(groups.flatMap((group) => group.items.map((item) => item.id)));
  const visible = groups.map((group) => ({
    title: group.title,
    items: group.items.filter((item) => dags.has(item.id) || (canConfigure && item.algorithms)),
  }));
  const other = [...dags.keys()].filter((id) => !known.has(id)).map((id) => ({ id, name: id }));
  return [...visible, { title: "其他任务", items: other }].filter((group) => group.items.length);
}

type Props = {
  item: Workflow;
  limits: Limits;
  dag?: AirflowDag;
  refresh: () => void;
  onDirty: (dirty: boolean) => void;
  canConfigure: boolean;
  reload: number;
};

function WorkflowPanel({ item, limits, dag, refresh, onDirty, canConfigure, reload }: Props) {
  const confirm = useConfirm();
  const path = `/api/airflow/dags/${encodeURIComponent(item.id)}`;
  const [tab, setTab] = useState("运行记录");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [runsRevision, setRunsRevision] = useState(0);
  const [conf, setConf] = useState("");
  const algorithms = canConfigure ? item.algorithms : undefined;
  const active = dag ? tab : "调度配置";

  async function action(operation: "trigger" | "toggle") {
    if (!dag) return;
    setError("");
    setMessage("");
    try {
      if (operation === "trigger") {
        const params = JSON.parse(conf.trim() || "{}");
        if (!params || Array.isArray(params) || typeof params !== "object")
          throw new Error("运行参数必须是 JSON 对象");
        if (item.requires_algorithm && !params.algorithm) throw new Error("请在运行参数中指定 algorithm");
        if (
          item.rollback &&
          !(await confirm({
            action: item.name,
            target: [
              item.id,
              params.algorithm,
              params.scene,
              params.target_type,
              params.target_version ?? params.version,
            ]
              .filter(Boolean)
              .join(" / "),
            description: "将触发回滚任务并切换在线版本。",
            danger: true,
          }))
        )
          return;
        setBusy(true);
        await api(`${path}/runs`, { method: "POST", body: { conf: params } });
        setMessage(`已触发 ${item.name}`);
        setRunsRevision((n) => n + 1);
        setTab("运行记录");
      } else {
        if (
          !(await confirm({
            action: dag.is_paused ? "启用调度" : "暂停调度",
            target: item.id,
            description: dag.is_paused
              ? "Airflow 将恢复对该任务的调度。"
              : "后续定时运行将暂停，已经启动的任务会继续执行。",
            danger: !dag.is_paused,
          }))
        )
          return;
        setBusy(true);
        await api(path, { method: "PATCH", body: { is_paused: !dag.is_paused } });
        setMessage(dag.is_paused ? "DAG 已启用" : "DAG 已暂停");
        refresh();
      }
    } catch (reason) {
      setError(
        reason instanceof SyntaxError ? "运行参数需要有效的 JSON 对象" : errorMessage(reason, "Airflow 操作失败"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel dag-detail">
      <div className="panel-title">
        <span>{item.name}</span>
        {dag && (
          <div className="actions">
            <button onClick={() => void action("toggle")} disabled={busy}>
              {dag.is_paused ? "启用" : "暂停"}
            </button>
            <button className="primary" onClick={() => void action("trigger")} disabled={busy}>
              立即运行
            </button>
          </div>
        )}
      </div>
      {dag && (
        <>
          <p className="muted">{dag.description || item.id}</p>
          <details className="dag-trigger">
            <summary>运行参数 · {dag.timetable_summary || "手动调度"}</summary>
            <input
              aria-label="运行参数 JSON"
              value={conf}
              onChange={(e) => setConf(e.target.value)}
              placeholder={item.requires_algorithm ? '{"algorithm":"hot"}' : "可选 JSON 对象，留空使用 DAG 默认值"}
            />
          </details>
        </>
      )}
      <Notice inline error={error} message={message} />
      <div className="entity-tabs">
        {["运行记录", "任务依赖", ...(algorithms ? ["调度配置"] : [])].map((name) => (
          <button
            key={name}
            disabled={!dag && name !== "调度配置"}
            className={active === name ? "active" : ""}
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {active === "运行记录" && <DagRuns key={`${reload}:${runsRevision}`} path={path} />}
      {active === "任务依赖" && <DagDefinition key={reload} path={path} />}
      {algorithms && (
        <div hidden={active !== "调度配置"}>
          <DagConfigEditor key={reload} dagId={item.id} labels={algorithms} limits={limits} onDirty={onDirty} />
        </div>
      )}
    </section>
  );
}

export default function AirflowPage({ canConfigure, catalog }: { canConfigure: boolean; catalog: Catalog }) {
  const confirm = useConfirm();
  const [listRevision, setListRevision] = useState(0);
  const [reload, setReload] = useState(0);
  const [selection, setSelection] = useState("");
  const [dirty, setDirty] = useState(false);
  const { data, error } = useResource<{ dags: AirflowDag[] }>("/api/airflow/dags", listRevision);
  const dags = new Map(data?.dags.map((dag) => [dag.dag_id, dag]));
  const sections = groupWorkflows(catalog.groups, dags, canConfigure);
  const items = sections.flatMap((group) => group.items);
  const selected = items.find((item) => item.id === selection) ?? items[0];

  async function select(id?: string) {
    if (id && selected?.id === id) return;
    if (
      dirty &&
      !(await confirm({
        action: "放弃修改",
        target: selected?.id ?? "调度配置",
        description: "尚未发布的调度配置将丢失。",
        danger: true,
      }))
    )
      return;
    setDirty(false);
    if (id) setSelection(id);
    else {
      setListRevision((n) => n + 1);
      setReload((n) => n + 1);
    }
  }

  return (
    <main>
      <PageHeader
        eyebrow="AIRFLOW CONTROL"
        title="Airflow 自动化"
        subtitle="按任务查看运行记录与依赖，管理每日召回的调度配置"
      >
        <RefreshButton onClick={() => select()}>刷新状态</RefreshButton>
      </PageHeader>
      <Notice error={error && `Airflow 任务列表不可用。${error}`} />
      {!data && !error ? (
        <div className="empty">正在读取 Airflow 任务…</div>
      ) : (
        <section className="dag-layout">
          <div className="dag-list panel">
            <div className="panel-title">
              <span>自动化任务</span>
              <b>{items.length}</b>
            </div>
            {sections.map((group) => (
              <section key={group.title}>
                <h2>{group.title}</h2>
                {group.items.map((item) => {
                  const dag = dags.get(item.id);
                  return (
                    <button
                      key={item.id}
                      onClick={() => select(item.id)}
                      className={selected === item ? "dag-item active" : "dag-item"}
                      aria-pressed={selected === item}
                    >
                      <span>
                        <strong>{item.name}</strong>
                        {item.name !== item.id && <small>{item.id}</small>}
                      </span>
                      <i className={`state ${dag && !dag.is_paused ? "running" : "paused"}`}>
                        {!dag ? "仅配置" : dag.is_paused ? "已暂停" : "已启用"}
                      </i>
                    </button>
                  );
                })}
              </section>
            ))}
          </div>
          {selected ? (
            <WorkflowPanel
              key={selected.id}
              reload={reload}
              item={selected}
              limits={catalog.limits}
              dag={dags.get(selected.id)}
              refresh={() => setListRevision((n) => n + 1)}
              canConfigure={canConfigure}
              onDirty={setDirty}
            />
          ) : (
            <div className="empty">暂无 Airflow 任务</div>
          )}
        </section>
      )}
      <footer>OpenRec Console · Airflow</footer>
    </main>
  );
}
