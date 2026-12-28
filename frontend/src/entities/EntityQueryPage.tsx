import { Field } from "../shared/Controls";
import { api, errorMessage } from "../shared/api";
import { Notice, PageHeader } from "../shared/Page";
import { useState } from "react";
type EntityKind = "user" | "item" | "event";
type EventResult = { id?: string; score?: number };
type EntityEventResult = { user_id: string; scene: string; event_type: string; events: EventResult[] };

export default function EntityQueryPage() {
  const [kind, setKind] = useState<EntityKind>("user");
  const [entityId, setEntityId] = useState("user_0");
  const [scene, setScene] = useState("scene_0");
  const [eventType, setEventType] = useState("click");
  const [result, setResult] = useState<unknown>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function query() {
    if (!entityId.trim() || (kind === "event" && (!scene.trim() || !eventType.trim()))) {
      setError("请填写完整查询条件");
      return;
    }
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const path =
        kind === "user"
          ? `/api/entities/users/${encodeURIComponent(entityId.trim())}`
          : kind === "item"
            ? `/api/entities/items/${encodeURIComponent(entityId.trim())}`
            : `/api/entities/events?${new URLSearchParams({ user_id: entityId.trim(), scene: scene.trim(), event_type: eventType.trim() })}`;
      setResult(await api<unknown>(path));
    } catch (reason) {
      setError(errorMessage(reason, "实体查询失败"));
    } finally {
      setBusy(false);
    }
  }

  const eventResult = kind === "event" && result ? (result as EntityEventResult) : null;
  return (
    <main>
      <PageHeader
        eyebrow="DATA INSPECTOR"
        title="实体排查"
        subtitle="按在线服务的真实读取口径查询 User、Item 与 Event"
      />
      <section className="entity-query panel">
        <div className="entity-tabs">
          {(["user", "item", "event"] as EntityKind[]).map((item) => (
            <button
              key={item}
              disabled={busy}
              className={kind === item ? "active" : ""}
              onClick={() => {
                setKind(item);
                setResult(null);
                setError("");
              }}
            >
              {item.toUpperCase()}
            </button>
          ))}
        </div>
        <form
          className="query-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!busy) void query();
          }}
        >
          <Field label={kind === "item" ? "Item ID" : "User ID"}>
            <input value={entityId} onChange={(event) => setEntityId(event.target.value)} />
          </Field>
          {kind === "event" && (
            <>
              <Field label="Scene">
                <input value={scene} onChange={(event) => setScene(event.target.value)} />
              </Field>
              <Field label="Event Type">
                <select value={eventType} onChange={(event) => setEventType(event.target.value)}>
                  <option>click</option>
                  <option>expose</option>
                  <option>buy</option>
                  <option>collect</option>
                  <option>stay</option>
                </select>
              </Field>
            </>
          )}
          <button className="primary" type="submit" disabled={busy}>
            {busy ? "查询中…" : "查询"}
          </button>
        </form>
      </section>
      <Notice error={error} />
      <section className="panel entity-result">
        <div className="panel-title">
          <span>查询结果</span>
          <small>{result ? "来自 rec-server / Redis" : "等待查询"}</small>
        </div>
        {!result && !error && <div className="empty">输入实体标识开始排查</div>}
        {eventResult && (
          <div className="event-summary">
            <span>
              USER <b>{eventResult.user_id}</b>
            </span>
            <span>
              SCENE <b>{eventResult.scene}</b>
            </span>
            <span>
              TYPE <b>{eventResult.event_type}</b>
            </span>
            <span>
              COUNT <b>{eventResult.events?.length || 0}</b>
            </span>
          </div>
        )}
        {eventResult ? (
          <div className="event-table">
            <div className="event-row head">
              <span>#</span>
              <span>Item ID</span>
              <span>Event Time</span>
              <span>Readable Time</span>
            </div>
            {(eventResult.events || []).map((event, index) => (
              <div className="event-row" key={`${event.id}-${index}`}>
                <span>{index + 1}</span>
                <code>{event.id || "—"}</code>
                <code>{event.score ?? "—"}</code>
                <span>{event.score ? new Date(event.score * 1000).toLocaleString() : "—"}</span>
              </div>
            ))}
            {eventResult.events?.length === 0 && <div className="empty">该条件下没有事件</div>}
          </div>
        ) : (
          result !== null && <pre className="entity-json">{JSON.stringify(result, null, 2)}</pre>
        )}
      </section>
      <section className="query-help">
        <article>
          <strong>User</strong>
          <p>当前用户画像、场景及扩展属性。</p>
        </article>
        <article>
          <strong>Item</strong>
          <p>物品状态、类目、时间和扩展属性。</p>
        </article>
        <article>
          <strong>Event</strong>
          <p>Redis 有序集合中的 Item 与事件时间。</p>
        </article>
      </section>
      <footer>OpenRec Console · Read-only diagnostics through rec-server QueryService</footer>
    </main>
  );
}
