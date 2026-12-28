import { useState, type FormEvent } from "react";
import { DataTable, Field } from "../shared/Controls";
import { LoadingState, Notice } from "../shared/Page";
import { useResource } from "../shared/useResource";
import { EntityLink } from "./EntityDetails";

type Kind = "user" | "item";
type Row = {
  id: string;
  scene: string;
  name?: string;
  country?: string;
  city?: string;
  title?: string;
  category?: string;
  status?: number;
};
type Cursor = { after_scene: string; after_id: string };
type Page = { rows: Row[]; checked: number; missing: number; next: Cursor | null };
type Props = { kind: Kind; showEvents: (id: string, scene: string) => void };

const fields = {
  user: [
    ["name", "用户名"],
    ["country", "国家或地区"],
    ["city", "城市"],
  ],
  item: [
    ["title", "标题关键词"],
    ["category", "类目"],
  ],
};

function Results({ kind, showEvents, query }: Props & { query: string }) {
  const [history, setHistory] = useState<Cursor[]>([]);
  const cursor = history.at(-1);
  const params = new URLSearchParams(query);
  if (cursor) for (const [key, value] of Object.entries(cursor)) params.set(key, value);
  const { data, loading, error } = useResource<Page>(`/api/entities/${kind}s?${params}`);
  if (!data)
    return (
      <>
        <LoadingState error={error}>正在核对在线字段…</LoadingState>
        {error && history.length > 0 && (
          <button className="refresh" onClick={() => setHistory(history.slice(0, -1))}>
            上一页
          </button>
        )}
      </>
    );
  const user = kind === "user";
  return (
    <>
      <div className="ops-tools">
        <span>
          第 {history.length + 1} 页 · 核对 {data.checked} 条 · 匹配 {data.rows.length} 条
          {data.missing > 0 && ` · ${data.missing} 条在线数据缺失`}
        </span>
        <button
          className="refresh"
          disabled={loading || !history.length}
          onClick={() => setHistory(history.slice(0, -1))}
        >
          上一页
        </button>
        <button
          className="refresh"
          disabled={loading || !data.next}
          onClick={() => data.next && setHistory([...history, data.next])}
        >
          下一页
        </button>
      </div>
      <DataTable
        label={user ? "用户检索结果" : "物品检索结果"}
        columns={
          user
            ? ["用户 ID", "索引场景", "用户名", "国家或地区", "城市", "联查"]
            : ["物品 ID", "场景", "标题", "类目", "状态码"]
        }
        empty={
          data.rows.length ? undefined : data.next ? "本页无匹配，请继续查看下一页" : "本页无匹配的在线实体"
        }
      >
        {data.rows.map((row) => (
          <tr key={JSON.stringify([row.scene, row.id])}>
            <td>
              <EntityLink kind={kind} id={row.id} />
            </td>
            <td>{row.scene}</td>
            {user ? (
              <>
                <td>{row.name || "—"}</td>
                <td>{row.country || "—"}</td>
                <td>{row.city || "—"}</td>
                <td>
                  <button className="text-action" onClick={() => showEvents(row.id, row.scene)}>
                    查看行为
                  </button>
                </td>
              </>
            ) : (
              <>
                <td>{row.title || "—"}</td>
                <td>{row.category || "—"}</td>
                <td>{row.status ?? "—"}</td>
              </>
            )}
          </tr>
        ))}
      </DataTable>
    </>
  );
}

export function EntitySearch({ kind, showEvents }: Props) {
  const [request, setRequest] = useState<{ query: string; revision: number }>();
  const [error, setError] = useState("");
  function clear() {
    setRequest(undefined);
    setError("");
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const params = new URLSearchParams();
    new FormData(event.currentTarget).forEach((v, k) => {
      const value = String(v).trim();
      if (value) params.set(k, value);
    });
    if (!params.size) {
      setError("请至少填写一个查询条件");
      return;
    }
    setRequest({ query: params.toString(), revision: (request?.revision ?? 0) + 1 });
  }
  return (
    <>
      <form className="query-form entity-search" onChange={clear} onReset={clear} onSubmit={submit}>
        {[...fields[kind], ["tag", "标签"], ["scene", "场景"]].map(([name, label]) => (
          <Field key={name} label={label}>
            <input
              name={name}
              maxLength={256}
              placeholder={name === "scene" ? "留空查所有场景" : undefined}
            />
          </Field>
        ))}
        <div className="actions">
          <button type="reset" className="refresh">
            重置
          </button>
          <button type="submit" className="primary">
            查询
          </button>
        </div>
      </form>
      <div className="query-hint">
        按生效的全文索引检索，每页核对 10 条在线记录。{kind === "user" ? "用户名" : "标题"}
        按分词匹配，其他条件精确匹配。新写入的数据可用 ID 直查。
      </div>
      <Notice inline error={error} />
      {request && (
        <Results key={request.revision} kind={kind} query={request.query} showEvents={showEvents} />
      )}
    </>
  );
}
