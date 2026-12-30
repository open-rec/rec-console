import { t } from "../i18n";
import { EntitySearch } from "./EntitySearch";
import { EventFields, initialEvents, eventPath } from "./EventFilters";
import { useState } from "react";
import { DataTable, Field } from "../shared/Controls";
import { LoadingState, PageHeader } from "../shared/Page";
import { useResource } from "../shared/useResource";
import { EntityDetails, ItemLink, displayValue, type Entity } from "./EntityDetails";

type EntityKind = "user" | "item" | "event";
type Events = {
  user_id: string;
  scene: string;
  event_type: string;
  events: { id: string; event_type?: string; score: number }[];
};

function EventHistory({ result }: { result: Events }) {
  const [filter, setFilter] = useState("");
  const [order, setOrder] = useState("desc");
  const rows = result.events
    .filter((row) => row.id.includes(filter.trim()))
    .sort((a, b) => (order === "desc" ? b.score - a.score : a.score - b.score));
  return (
    <>
      <div className="ops-tools">
        <span>
          {result.user_id} · {result.scene} · {result.event_type === "*" ? t("全部常用行为") : result.event_type}{" "}
          · {rows.length} / {result.events.length} {t("条")}
        </span>
        <input
          type="search"
          aria-label={t("筛选物品 ID")}
          placeholder={t("筛选物品 ID")}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <select aria-label={t("时间排序")} value={order} onChange={(e) => setOrder(e.target.value)}>
          <option value="desc">{t("最新在前")}</option>
          <option value="asc">{t("最早在前")}</option>
        </select>
      </div>
      <DataTable
        label={t("行为明细")}
        columns={[t("物品 ID"), t("行为类型"), t("事件时间（本地）"), t("时间戳（秒）")]}
        empty={!result.events.length ? t("该条件下没有事件") : !rows.length ? t("没有匹配的物品") : undefined}
      >
        {rows.map((event) => (
          <tr key={JSON.stringify([event.event_type, event.id])}>
            <td>
              <ItemLink id={event.id} />
            </td>
            <td>{event.event_type ?? result.event_type}</td>
            <td>{displayValue("eventTime", event.score)}</td>
            <td>
              <code>{event.score}</code>
            </td>
          </tr>
        ))}
      </DataTable>
    </>
  );
}

function Result({ path, kind, showEvents }: { path: string; kind: EntityKind; showEvents: () => void }) {
  const { data, error } = useResource<Entity | Events>(path);
  if (!data) return <LoadingState error={error}>{t("正在查询…")}</LoadingState>;
  if (kind === "event") return <EventHistory result={data as Events} />;
  return (
    <>
      {kind === "user" && (
        <div className="ops-tools">
          <span>{t("用户画像")}</span>
          <button className="text-action" onClick={showEvents}>
            {t("查看用户行为 →")}
          </button>
        </div>
      )}
      <EntityDetails entity={data} />
    </>
  );
}

export default function EntityQueryPage() {
  const [kind, setKind] = useState<EntityKind>("user");
  const [user, setUser] = useState("user_0");
  const [item, setItem] = useState("item_2");
  const [filters, setFilters] = useState(initialEvents);
  const [search, setSearch] = useState(false);
  const [request, setRequest] = useState<{ path: string; revision: number }>();
  const identity = kind === "item" ? item : user;
  function query(path: string) {
    setRequest({ path, revision: (request?.revision ?? 0) + 1 });
  }
  function showEvents(id: string, scene: string) {
    const events = { ...initialEvents, scene: scene.trim() || "scene_0", event_type: "*" };
    setFilters(events);
    setUser(id);
    setKind("event");
    setSearch(false);
    query(eventPath(id, events));
  }
  return (
    <main>
      <PageHeader
        eyebrow="DATA INSPECTOR"
        title={t("实体排查")}
        subtitle={t("按 ID 查询在线数据，或从搜索索引定位用户和物品并核对用户行为")}
      />
      <section className="entity-query panel">
        <div className="entity-tabs">
          {(["user", "item", "event"] as const).map((key) => (
            <button
              key={key}
              aria-pressed={kind === key}
              className={kind === key ? "active" : ""}
              onClick={() => {
                setKind(key);
                setSearch(false);
                setRequest(undefined);
              }}
            >
              {key.toUpperCase()}
            </button>
          ))}
        </div>
        {kind !== "event" && (
          <div className="view-toggle lookup-mode">
            <button
              aria-pressed={!search}
              onClick={() => {
                setSearch(false);
                setRequest(undefined);
              }}
            >
              {t("ID 直查")}
            </button>
            <button
              aria-pressed={search}
              onClick={() => {
                setSearch(true);
                setRequest(undefined);
              }}
            >
              {t("条件检索")}
            </button>
          </div>
        )}
        {kind !== "event" && search ? (
          <EntitySearch key={kind} kind={kind} showEvents={showEvents} />
        ) : (
          <form
            className={`query-form ${kind === "event" ? "event-fields" : "id-lookup"}`}
            onChange={() => setRequest(undefined)}
            onSubmit={(e) => {
              e.preventDefault();
              query(
                kind === "event"
                  ? eventPath(user, filters)
                  : `/api/entities/${kind}s/${encodeURIComponent(identity.trim())}`,
              );
            }}
          >
            <Field label={kind === "item" ? "Item ID" : "User ID"}>
              <input
                required
                value={identity}
                onChange={(e) => (kind === "item" ? setItem : setUser)(e.target.value)}
              />
            </Field>
            {kind === "event" && <EventFields value={filters} set={setFilters} />}
            <div className="actions">
              {kind === "event" && (
                <button
                  className="refresh"
                  type="button"
                  onClick={() => {
                    setFilters(initialEvents);
                    setRequest(undefined);
                  }}
                >
                  {t("重置条件")}
                </button>
              )}
              <button
                className="primary"
                type="submit"
                disabled={!identity.trim() || (kind === "event" && !filters.scene.trim())}
              >
                {t("查询")}
              </button>
            </div>
          </form>
        )}
      </section>
      {!search && (
        <section className="panel entity-result">
          <div className="panel-title">
            <span>{t("查询结果")}</span>
            <small>{t("rec-server / Redis · 只读")}</small>
          </div>
          {request ? (
            <Result
              key={request.revision}
              path={request.path}
              kind={kind}
              showEvents={() => showEvents(user.trim(), filters.scene)}
            />
          ) : (
            <div className="empty">{t("输入实体标识开始排查")}</div>
          )}
        </section>
      )}
      <footer>
        {t("行为记录按用户、场景和类型查询，同一物品每种行为只保留一个时间点。时间范围包含起止时刻。")}
      </footer>
    </main>
  );
}
