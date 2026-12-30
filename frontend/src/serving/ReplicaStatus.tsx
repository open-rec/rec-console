import { t } from "../i18n";
import { useResource } from "../shared/useResource";

type Replica = {
  available: boolean;
  managed: boolean;
  usingDefaults: boolean;
  synchronized: boolean;
  current: number;
  desired: number;
  lastSync: number;
};
type Sync = { individual: boolean; replicas: Replica[] };

export function ReplicaSummary({ individual, replicas }: Sync) {
  const latest = Math.max(...replicas.filter((r) => r.available && r.managed).map((r) => r.desired));
  return (
    <div className="replica-list" role="status">
      {replicas.map((r, index) => {
        const matched = r.synchronized && r.current === latest;
        const label = !r.available ? t("不可达") : !r.managed ? t("本地配置") : r.usingDefaults
          ? t("使用默认配置") : matched ? t("已同步") : t("待同步");
        return (
          <span key={index} className={label === t("已同步") ? "in-sync" : ""}>
            {individual ? t("实例 {0}", index + 1) : t("当前响应实例")} · {label}
            {r.available && r.managed && ` · r${r.current} / r${latest}`}
            {!!r.lastSync && ` · ${new Date(r.lastSync * 1000).toLocaleTimeString()}`}
          </span>
        );
      })}
    </div>
  );
}

export function ReplicaStatus() {
  const { data, error } = useResource<Sync>("/api/runtime/sync");
  if (error) return <p role="status">{t("实例同步状态不可用")}</p>;
  return data ? <ReplicaSummary {...data} /> : null;
}
