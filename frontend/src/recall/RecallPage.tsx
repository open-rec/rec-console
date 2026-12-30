import { t } from "../i18n";
import { PublicationHistory } from "../shared/PublicationHistory";
import { ItemLink } from "../entities/EntityDetails";
import { useConfirm } from "../shared/ConfirmDialog";
import { DataTable } from "../shared/Controls";
import { api, errorMessage } from "../shared/api";
import { Notice, PageHeader, RefreshButton } from "../shared/Page";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Catalog } from "../shared/catalog";

import { channelStatus, integrity, type Release, type ReleaseSet } from "./status";

function RecallPreview({ channel, label }: { channel: "hot" | "new"; label: string }) {
  const [scene, setScene] = useState("scene_0");
  const [size, setSize] = useState("10");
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
      const query = new URLSearchParams({ scene: scene.trim(), size });
      setItems(await api<{ id: string; score: number }[]>(`/api/recall/preview/${channel}?${query}`));
    } catch (reason) {
      setError(errorMessage(reason, t("在线预览失败")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel recall-preview">
      <div className="panel-title">
        <span>{label} {t("· 在线预览")}</span>
        <b>{items ? t("返回 {0} 条", items.length) : `TOP ${size}`}</b>
      </div>
      <form onSubmit={preview}>
        <label>
          {t("场景")}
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
        <label>
          {t("条数")}
          <select
            disabled={busy}
            value={size}
            onChange={(e) => {
              setSize(e.target.value);
              setItems(null);
            }}
          >
            {["10", "20", "50", "100"].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button className="refresh" disabled={busy || !scene.trim()}>
          {busy ? t("查询中…") : t("查询榜单")}
        </button>
        <span>
          {channel === "new" ? t("已发布索引与实时变更合并，按发布时间排序") : t("按已发布索引中的热度排序")}
          {t("，不记录曝光。")}
        </span>
      </form>
      <Notice inline error={error} />
      {items &&
        (items.length ? (
          <DataTable label={label + t("在线预览")} columns={[t("排名"), t("物品 ID"), t("召回分数")]}>
            {items.map((row, i) => (
              <tr key={row.id}>
                <td>{i + 1}</td>
                <td>
                  <ItemLink id={row.id} />
                </td>
                <td>{row.score.toPrecision(6)}</td>
              </tr>
            ))}
          </DataTable>
        ) : (
          <div className="empty">{t("这个场景暂无可见候选")}</div>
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
  const [failures, setFailures] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const results = await Promise.allSettled(
      algorithms.map((algorithm) => api<ReleaseSet>(`/api/recall/releases/${algorithm}`)),
    );
    const next: Record<string, ReleaseSet> = {};
    const errors: Record<string, string> = {};
    results.forEach((result, i) => {
      if (result.status === "fulfilled") next[algorithms[i]] = result.value;
      else errors[algorithms[i]] = errorMessage(result.reason, t("无法加载召回索引"));
    });
    setData(next);
    setFailures(errors);
    setLoading(false);
  }, [algorithms]);

  useEffect(() => {
    void load();
  }, [load]);

  async function operate(action: "switch" | "rollback", release: Release) {
    const target = release.index;
    const difference = active ? release.documents - active.documents : null;
    const delta =
      difference == null
        ? ""
        : t("，较当前{0} {1} 条", difference >= 0 ? t("增加") : t("减少"), Math.abs(difference).toLocaleString());
    if (
      !(await confirm({
        action: action === "rollback" ? t("回滚召回索引") : t("切换召回索引"),
        target: `${labels[selected]} / ${target}`,
        description: t("{0} 将立即指向此版本。目标共 {1} 条文档{2}。", current.alias, release.documents.toLocaleString(), delta),
        danger: action === "rollback",
      }))
    )
      return;
    setWorking(target);
    setError("");
    setMessage("");
    try {
      const body = { algorithm: selected, target_index: target };
      const result = await api<{ index: string }>(`/api/recall/releases/${action}`, {
        method: "POST",
        body,
      });
      setMessage(t("{0}成功：{1}", action === "switch" ? t("切换") : t("回滚"), result.index));
      await load();
    } catch (reason) {
      setError(errorMessage(reason, t("操作失败")));
    } finally {
      setWorking("");
    }
  }

  const current = data[selected];
  const active = current?.releases.find((release) => release.active);
  const previous = current?.releases.find(
    (release) => release.index === current.rollback_target && !release.active && release.published,
  );
  const totalIndexes = Object.values(data).reduce((sum, item) => sum + item.indexes.length, 0);

  const online = Object.values(data).filter((set) => channelStatus(set) === t("在线")).length;
  const offline = Object.keys(failures).length;
  const locked = loading || !!working || current?.publication?.status === "PENDING";

  return (
    <main className="recall-page">
      <PageHeader
        eyebrow="RECALL OPERATIONS"
        title={t("召回索引管理")}
        subtitle={t("查看、切换并安全回滚在线召回版本")}
      >
        <RefreshButton onClick={() => void load()} disabled={loading || !!working}>
          {t("刷新状态")}
        </RefreshButton>
      </PageHeader>

      <section className="metrics">
        <article>
          <span>{t("召回通道")}</span>
          <strong>{algorithms.length}</strong>
          <small>{t("物品及用户召回")}</small>
        </article>
        <article>
          <span>{t("物理索引")}</span>
          <strong>{loading ? "—" : totalIndexes}</strong>
          <small>{offline ? t("{0} 个通道读取失败", offline) : t("跨全部召回通道")}</small>
        </article>
        <article>
          <span>{t("在线通道")}</span>
          <strong>{loading ? "—" : `${online} / ${algorithms.length}`}</strong>
          <small>{t("别名指向单一非空索引，已记录的文档数校验通过")}</small>
        </article>
      </section>

      <section className="workspace">
        <div className="tabs">
          {algorithms.map((algorithm) => {
            const status = loading ? "…" : failures[algorithm] ? t("读取失败") : channelStatus(data[algorithm]);
            const tone =
              status === t("在线") ? "ok" : ["…", t("未构建"), t("未激活")].includes(status) ? "idle" : "issue";
            return (
              <button
                key={algorithm}
                disabled={!!working}
                onClick={() => {
                  setSelected(algorithm);
                  setMessage("");
                  setError("");
                }}
                className={selected === algorithm ? "tab active" : "tab"}
              >
                <span>{labels[algorithm]}</span>
                <small className={tone}>{status}</small>
              </button>
            );
          })}
        </div>

        <Notice inline error={error || failures[selected]} message={message} />

        <div className="section-head">
          <div>
            <h2>{labels[selected]}</h2>
            <p>
              {selected} ·{" "}
              {current
                ? t("{0} 个版本 · {1} 个保留备份", current.indexes.length, current.releases.filter((r) => r.published && !r.active).length)
                : t("索引状态")}
            </p>
          </div>
          <button
            className="rollback"
            disabled={!previous || !!integrity(previous) || locked}
            onClick={() => previous && void operate("rollback", previous)}
          >
            {t("↶ 回滚上一版本")}
          </button>
        </div>

        {current?.publication?.status === "PENDING" && (
          <div className="ops-warning">{t("索引切换待确认，请刷新核对")} {current.publication.desired}</div>
        )}
        {current && <PublicationHistory key={current.alias + active?.index} kind="recall" resource={current.alias} label={t("索引切换记录")} />}
        <div className="release-list">
          {loading && <div className="empty">{t("正在同步 Elasticsearch 状态…")}</div>}
          {!loading && current && !current.releases.length && <div className="empty">{t("当前没有可用索引")}</div>}
          {current?.releases.map((release) => (
            <article className={release.active ? "release active" : "release"} key={release.index}>
              <div className="version-line">
                <span className="database">◆</span>
                <div>
                  <h3>{release.index}</h3>
                  <p>
                    {shortDate(release.index)}
                    {release.index === previous?.index && t(" · 回滚目标")}
                  </p>
                  {release.activated_at && <p>{t("上次生效")} {new Date(release.activated_at).toLocaleString()}</p>}
                  {integrity(release) && <p className="issue">{integrity(release)}</p>}
                </div>
              </div>
              <div className="documents">
                <strong>{release.documents.toLocaleString()}</strong>
                <span>{t("文档")}</span>
              </div>
              <div className={release.active ? "badge online" : "badge standby"}>
                <span />
                {release.active ? "ONLINE" : release.published ? "STANDBY" : "STAGING"}
              </div>
              {release.active ? (
                <span className="current">{t("当前生效")}</span>
              ) : (
                <button
                  className="switch"
                  disabled={locked || !release.published || !!integrity(release)}
                  onClick={() => void operate("switch", release)}
                >
                  {working === release.index ? t("切换中…") : t("切换至此版本")}
                </button>
              )}
            </article>
          ))}
        </div>

        {current && (
          <div className="alias">
            <span>ACTIVE ALIAS</span>
            <code>{current.alias}</code>
            <b>→</b>
            <code>{current.active_indexes.join("、") || t("未绑定")}</code>
          </div>
        )}
      </section>
      {!loading &&
        active &&
        current.active_indexes.length === 1 &&
        (selected === "new" || selected === "hot") && (
          <RecallPreview key={active.index} channel={selected} label={labels[selected]} />
        )}
      <footer>{t("OpenRec Console · Internal control plane · 操作将直接影响在线召回流量")}</footer>
    </main>
  );
}
