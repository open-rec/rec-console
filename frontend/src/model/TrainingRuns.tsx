import type { Run, Target } from "./types";
export function TrainingRuns({ runs, target }: { runs: Run[]; target: Target }) {
  const visible = runs.filter((run) => (run.conf?.target_type ?? "item") === target);
  return (
    <section className="panel training-runs">
      <div className="panel-title">
        <span>最近训练任务</span>
        <small>每 10 秒刷新</small>
      </div>
      {visible.map((run) => (
        <div key={run.dag_run_id}>
          <code>{run.dag_run_id}</code>
          <span>
            {run.conf?.model_type?.toUpperCase()} · {run.conf?.revision}
          </span>
          <strong>{run.state}</strong>
        </div>
      ))}
      {!visible.length && <p>暂无训练任务</p>}
    </section>
  );
}
