import { t } from "../i18n";
import { useState } from "react";
import { LoadingState, Notice } from "../shared/Page";
import { useResource } from "../shared/useResource";

type DagRun = { dag_run_id: string; state: string; start_date?: string };
type TaskInstance = { task_id: string; state: string; try_number?: number };
type DagTask = { task_id: string; downstream_task_ids?: string[]; operator_name?: string };
type DagDetail = { dag: unknown; tasks: DagTask[]; config: unknown };

export function DagDefinition({ path }: { path: string }) {
  const { data, error } = useResource<DagDetail>(path);
  const [selected, setSelected] = useState("");
  if (!data) return <LoadingState error={error}>{t("正在读取任务依赖…")}</LoadingState>;
  const task = data.tasks.find((item) => item.task_id === selected) ?? data.tasks[0];
  if (!task) return <div className="empty">{t("暂无任务定义")}</div>;
  return (
    <section className="dag-definition">
      <div className="panel-title">
        <span>{t("任务定义与依赖")}</span>
        <small>{data.tasks.length} TASKS</small>
      </div>
      <div className="dag-task-list">
        {data.tasks.map((item) => (
          <button
            key={item.task_id}
            className={task === item ? "active" : ""}
            onClick={() => setSelected(item.task_id)}
          >
            <strong>{item.task_id}</strong>
            <small>{item.operator_name || "Airflow Task"}</small>
            <span>→ {item.downstream_task_ids?.join(", ") || "END"}</span>
          </button>
        ))}
      </div>
      <div className="dag-config-detail">
        <div>
          <strong>{t("任务配置 ·")} {task.task_id}</strong>
          <pre>{JSON.stringify(task, null, 2)}</pre>
        </div>
        <div>
          <strong>{t("DAG 当前配置")}</strong>
          <pre>{JSON.stringify(data.config || data.dag, null, 2)}</pre>
        </div>
      </div>
    </section>
  );
}

function TaskLog({ path }: { path: string }) {
  const { data, error } = useResource<unknown>(path);
  if (error) return <Notice inline error={error} />;
  return (
    <pre className="task-log">
      {(typeof data === "string" ? data : JSON.stringify(data, null, 2)) || t("正在读取日志…")}
    </pre>
  );
}

function RunTasks({ path, run }: { path: string; run: string }) {
  const { data, error } = useResource<{ task_instances: TaskInstance[] }>(path);
  const [log, setLog] = useState("");
  if (!data) return <LoadingState error={error}>{t("正在读取任务状态…")}</LoadingState>;
  return (
    <div className="task-drawer">
      <div className="panel-title">
        <span>{run}</span>
        <small>Task instances</small>
      </div>
      {data.task_instances.map((task) => (
        <button
          className="task-row"
          key={task.task_id}
          onClick={() =>
            setLog(`${path}/${encodeURIComponent(task.task_id)}/logs?try_number=${task.try_number || 1}`)
          }
        >
          <code>{task.task_id}</code>
          <span>try {task.try_number ?? 0}</span>
          <i className={`run-state ${task.state}`}>{task.state || "none"}</i>
        </button>
      ))}
      {log && <TaskLog key={log} path={log} />}
    </div>
  );
}

export function DagRuns({ path }: { path: string }) {
  const { data, error } = useResource<{ dag_runs: DagRun[] }>(`${path}/runs`);
  const [selected, setSelected] = useState("");
  if (!data) return <LoadingState error={error}>{t("正在读取运行记录…")}</LoadingState>;
  if (!data.dag_runs.length) return <div className="empty">{t("暂无运行记录")}</div>;
  return (
    <div className="run-list">
      {data.dag_runs.map((run) => (
        <div key={run.dag_run_id}>
          <button
            className="run"
            onClick={() => setSelected(selected === run.dag_run_id ? "" : run.dag_run_id)}
            aria-expanded={selected === run.dag_run_id}
          >
            <code title={run.dag_run_id}>{run.dag_run_id}</code>
            <span>{run.start_date ? new Date(run.start_date).toLocaleString() : "—"}</span>
            <i className={`run-state ${run.state}`}>{run.state}</i>
          </button>
          {selected === run.dag_run_id && (
            <RunTasks path={`${path}/runs/${encodeURIComponent(selected)}/tasks`} run={selected} />
          )}
        </div>
      ))}
    </div>
  );
}
