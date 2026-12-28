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
          <div className="training-identity">
            <code>{run.dag_run_id}</code>
            <small>
              {run.start_date ? new Date(run.start_date).toLocaleString() : "等待启动"}
              {run.duration != null && ` · 用时 §{run.duration.toFixed(1)} 秒`}
            </small>
          </div>
          <span>
            {[run.conf?.scene, run.conf?.model_type?.toUpperCase(), run.conf?.revision]
              .filter(Boolean)
              .join(" · ")}
          </span>
          <strong className={run.state === "failed" ? "issue" : ""}>{run.state}</strong>
        </div>
      ))}
      {!visible.length && <p>暂无训练任务</p>}
    </section>
  );
}
