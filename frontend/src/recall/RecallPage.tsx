import { useConfirm } from "../shared/ConfirmDialog";
import { DataTable } from "../shared/Controls";
import { api, errorMessage } from "../shared/api";
import { Notice, PageHeader, RefreshButton } from "../shared/Page";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Catalog } from "../shared/catalog";

type Release = { index: string; active: boolean; published: boolean; documents: number };
type ReleaseSet = {
  algorithm: string;
  active_indexes: string[];
  indexes: string[];
  releases: Release[];
};

function RecallPreview({ channel, label }: { channel: "hot" | "new"; label: string }) {
  const [scene, setScene] = useState("scene_0");
  const [items, setItems] = useState<{ id: string; score: number }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function preview(event: React.FormEvent) {
    event.preventDefault();
    if (!scene.trim() || busy) return;
    setBusy(true);
    setError("");
    setItems(null);
    try {
      const query = new URLSearchParams({ scene: scene.trim(), size: "10" });
      setItems(await api<{ id: string; score: number }[]>(`/api/recall/preview/${channel}?${query}`));
    } catch (reason) {
      setError(errorMessage(reason, "在线预览失败"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel recall-preview">
      <div className="panel-title">
        <span>{label} · 在线预览</span>
        <b>TOP 10</b>
      </div>
      <form onSubmit={preview}>
        <label>
          场景
          <input
            value={scene}
            required
            maxLength={256}
            disabled={busy}
            onChange={(event) => {
              setScene(event.target.value);
              setItems(null);
              setError("");
            }}
          />
        </label>
        <button className="refresh" disabled={busy || !scene.trim()}>
          {busy ? "查询中…" : "查询榜单"}
        </button>
        <span>
          {channel === "new" ? "已发布索引与实时变更合并，按发布时间排序" : "按已发布索引中的热度排序"}
          ，不记录曝光。
        </span>
      </form>
      <Notice inline error={error} />
      {items &&
        (items.length ? (
          <DataTable label={label + "在线预览"} columns={["排名", "物品 ID", "召回分数"]}>
            {items.map((row, i) => (
              <tr key={row.id}>
                <td>{i + 1}</td>
                <td>{row.id}</td>
                <td>{row.score.toPrecision(6)}</td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <div className="empty">这个场景暂无可见候选</div>
        ))}
    </section>
  );
}

function shortDate(index: string) {
  const match = index.match(/-(\d{4})(\d{2})(\d{2})-(r\d+)$/);
  return match ? `${match[1]}-${match[2]}-${match[3]} · ${match[4]}` : index;
}

export default function RecallPage({ catalog }: { catalog: Catalog }) {
  const confirm = useConfirm();
  const labels = catalog.indexes;
  const algorithms = useMemo(() => Object.keys(labels), [labels]);
  const [selected, setSelected] = useState(algorithms[0]);
  const [data, setData] = useState<Record<string, ReleaseSet>>({});
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const results = await Promise.all(
        algorithms.map((algorithm) => api<ReleaseSet>(`/api/recall/releases/${algorithm}`)),
      );
      setData(Object.fromEntries(results.map((result) => [result.algorithm, result])));
    } catch (reason) {
      setError(errorMessage(reason, "无法加载召回索引"));
    } finally {
      setLoading(false);
    }
  }, [algorithms]);

  useEffect(() => {
    void load();
  }, [load]);

  async function operate(action: "switch" | "rollback", target?: string) {
    if (
      !(await confirm({
        action: action === "rollback" ? "回滚召回索引" : "切换召回索引",
        target: `${labels[selected]} / ${target ?? "上一个保留版本"}`,
        description: "在线召回将立即读取切换后的索引。",
        danger: action === "rollback",
      }))
    )
      return;
    setWorking(target || action);
    setError("");
    setMessage("");
    try {
      const body = action === "switch" ? { algorithm: selected, target_index: target } : { algorithm: selected };
      const result = await api<{ index: string }>(`/api/recall/releases/${action}`, {
        method: "POST",
        body,
      });
      setMessage(`${action === "switch" ? "切换" : "回滚"}成功：${result.index}`);
      await load();
    } catch (reason) {
      setError(errorMessage(reason, "操作失败"));
    } finally {
      setWorking("");
    }
  }

  const current = data[selected];
  const active = current?.releases.find((release) => release.active);
  const previous = current?.releases.find((release) => !release.active && release.published);
  const totalIndexes = Object.values(data).reduce((sum, item) => sum + item.indexes.length, 0);

  return (
    <main>
      <PageHeader eyebrow="RECALL OPERATIONS" title="召回索引管理" subtitle="查看、切换并安全回滚在线召回版本">
        <RefreshButton onClick={() => void load()} disabled={loading}>
          刷新状态
        </RefreshButton>
      </PageHeader>

      <section className="metrics">
        <article>
          <span>召回通道</span>
          <strong>{algorithms.length}</strong>
          <small>物品及用户召回</small>
        </article>
        <article>
          <span>已加载索引</span>
          <strong>{loading ? "—" : totalIndexes}</strong>
          <small>跨全部召回通道</small>
        </article>
        <article>
          <span>版本保留策略</span>
          <strong>2</strong>
          <small>在线版本 + 回滚版本</small>
        </article>
      </section>

      <section className="workspace">
        <div className="tabs">
          {algorithms.map((algorithm) => (
            <button
              key={algorithm}
              onClick={() => setSelected(algorithm)}
              className={selected === algorithm ? "tab active" : "tab"}
            >
              <span>{labels[algorithm]}</span>
              <code>{algorithm}</code>
            </button>
          ))}
        </div>

        <Notice inline error={error} message={message} />

        <div className="section-head">
          <div>
            <h2>{labels[selected]}</h2>
            <p>物理索引按业务日期与修订版本排列</p>
          </div>
          <button className="rollback" disabled={!previous || !!working} onClick={() => void operate("rollback")}>
            ↶ 回滚上一版本
          </button>
        </div>

        <div className="release-list">
          {loading && <div className="empty">正在同步 Elasticsearch 状态…</div>}
          {!loading && !current?.releases.length && <div className="empty">当前没有可用索引</div>}
          {current?.releases.map((release) => (
            <article className={release.active ? "release active" : "release"} key={release.index}>
              <div className="version-line">
                <span className="database">◆</span>
                <div>
                  <h3>{release.index}</h3>
                  <p>{shortDate(release.index)}</p>
                </div>
              </div>
              <div className="documents">
                <strong>{release.documents.toLocaleString()}</strong>
                <span>documents</span>
              </div>
              <div className={release.active ? "badge online" : "badge standby"}>
                <span />
                {release.active ? "ONLINE" : release.published ? "STANDBY" : "STAGING"}
              </div>
              {release.active ? (
                <span className="current">当前生效</span>
              ) : (
                <button
                  className="switch"
                  disabled={!!working || !release.published}
                  onClick={() => void operate("switch", release.index)}
                >
                  {working === release.index ? "切换中…" : "切换至此版本"}
                </button>
              )}
            </article>
          ))}
        </div>

        {active && (
          <div className="alias">
            <span>ACTIVE ALIAS</span>
            <code>openrec-recall-{selected}-active</code>
            <b>→</b>
            <code>{active.index}</code>
          </div>
        )}
      </section>
      {!loading && active && (selected === "new" || selected === "hot") && (
        <RecallPreview key={active.index} channel={selected} label={labels[selected]} />
      )}
      <footer>OpenRec Console · Internal control plane · 操作将直接影响在线召回流量</footer>
    </main>
  );
}
