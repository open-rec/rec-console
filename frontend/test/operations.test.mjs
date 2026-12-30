import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const render = (component, props) => renderToStaticMarkup(createElement(component, props));

test("classify unbuilt, ambiguous and mismatched recall aliases independently", async () => {
  const { channelStatus, integrity } = await vite.ssrLoadModule("/src/recall/status.ts");
  const release = { index: "hot-v1", active: true, published: false, documents: 11 };
  assert.equal(channelStatus({ indexes: [], active_indexes: [], releases: [] }), "未构建");
  assert.match(channelStatus({ active_indexes: ["a", "b"] }), /多个/);
  const set = { indexes: ["hot-v1"], active_indexes: ["hot-v1"], releases: [release] };
  assert.equal(channelStatus(set), "在线");
  assert.match(channelStatus({ ...set, publication: { status: "DRIFT" } }), /不一致/);
  assert.match(channelStatus({ ...set, publication: { status: "PENDING" } }), /待确认/);
  assert.match(integrity({ ...release, expected_documents: 10 }), /预期 10/);
  assert.match(integrity({ ...release, published: true }), /缺少/);
  assert.match(integrity({ ...release, documents: 0 }), /空索引/);
});

test("render extension fields and preserve plain text and false values", async () => {
  const { EntityDetails } = await vite.ssrLoadModule("/src/entities/EntityDetails.tsx");
  const html = render(EntityDetails, {
    entity: { status: 0, extFields: '{"fresh":false,"colors":["red","blue"]}' },
  });
  assert.match(html, /<dd>0<\/dd>/);
  assert.match(html, /<dd>false<\/dd>/);
  assert.match(html, /red、blue/);
  assert.match(render(EntityDetails, { entity: { extFields: "<raw>" } }), /<dd>&lt;raw&gt;<\/dd>/);
});

test("monitor distinguishes idle counters, missing series and partial scrape failures", async () => {
  const { snapshot } = await vite.ssrLoadModule("/src/monitor/metrics.ts");
  const row = (summary, n, job) => ({ metric: { summary, job }, value: [1000, n] });
  const data = snapshot([
    row("recommend", "0"),
    row("empty", "NaN"),
    row("targets", "3", "hbase"),
    row("scraped", "2", "hbase"),
  ]);
  assert.deepEqual(
    data.cards.map(([, n]) => n),
    ["0.00", undefined, undefined, undefined],
  );
  assert.deepEqual(data.jobs, [{ job: "hbase", up: 2, count: 3 }]);
});

test("use UTC ranges and preserve missing denominators in both CSV and chart", async () => {
  const { isoDate, dateError, dailyCsv, percent } = await vite.ssrLoadModule("/src/analytics/metrics.ts");
  assert.equal(isoDate(-1, new Date("2026-01-01T00:10:00Z")), "2025-12-31");
  assert.ok(dateError("2026-12-29", "2026-12-28"));
  assert.ok(dateError("2025-01-01", "2026-12-28"));
  assert.equal(percent(0, 0), "—");
  assert.equal(percent(0, 15), "0.00%");
  const row = {
    dt: "2026-12-28",
    exposes: 0,
    clicks: 2,
    purchases: 0,
    active_items: 1,
    gmv: 0,
    pv_ctr: 0,
    pv_cvr: 0,
  };
  assert.equal(dailyCsv([row]).split("\r\n")[1], "2026-12-28,0,2,0,1,0,,0");
});

test("check the actual rank artifact and target, including bootstrap models", async () => {
  const { matchesModel, RuntimeStatus } = await vite.ssrLoadModule("/src/model/RuntimeStatus.tsx");
  const active = { scene: "global", version: "v1", target_type: "item", model: "lr.pth" };
  const model = { target_type: "item", path: "/models/releases/item/global/v1/lr.pth" };
  assert.ok(matchesModel("item", active, model));
  const digests = { model: "one", feature: "two" };
  assert.equal(matchesModel("item", { ...active, digests },
    { ...model, digests: { model: "one", feature: "changed" } }), false);
  assert.equal(matchesModel("user", active, model), false);
  assert.equal(matchesModel("item", active, { ...model, path: model.path + ".old" }), false);
  const html = render(RuntimeStatus, {
    target: "item",
    releases: { active },
    runtime: {
      ready: false,
      targets_ready: { item: true },
      model_loaded: true,
      model: { ...model, path: "/bootstrap-models/lr.pth" },
    },
  });
  assert.match(html, /最近发布记录不同/);
  assert.match(html, /启动模型/);
  assert.match(html, /已加载 · 就绪/);
});

test("model comparisons surface incomparable scenes and role-specific feature changes", async () => {
  const { VersionComparison } = await vite.ssrLoadModule("/src/model/VersionComparison.tsx");
  const a = {
    scene: "global",
    version: "v1",
    model_type: "fm",
    metrics: { auc: 0 },
    feature_selection: { user: ["user.age"] },
  };
  const b = { ...a, scene: "home", feature_selection: { candidate: ["user.age"] } };
  const html = render(VersionComparison, { pair: [a, b] });
  for (const pattern of [/AUC 不宜直接比较/, /user · user.age/, /candidate · user.age/, /0.0000/])
    assert.match(html, pattern);
});

test("translate local event bounds to inclusive Unix seconds and encode IDs", async () => {
  const { initialEvents, eventPath } = await vite.ssrLoadModule("/src/entities/EventFilters.tsx");
  const path = eventPath("u&1", {
    ...initialEvents,
    scene: "s + 1",
    event_type: "*",
    item_id: "/i?",
    start: "2026-08-01T12:30:15",
    end: "2026-08-01T12:30:16",
  });
  const params = new URL(path, "http://localhost").searchParams;
  assert.equal(params.get("user_id"), "u&1");
  assert.equal(params.get("scene"), "s + 1");
  assert.equal(params.get("event_type"), "*");
  assert.equal(params.get("item_id"), "/i?");
  assert.equal(Number(params.get("start_time")), new Date(2026, 7, 1, 12, 30, 15).getTime() / 1000);
  assert.equal(Number(params.get("end_time")) - Number(params.get("start_time")), 1);
  assert.doesNotMatch(eventPath("u", initialEvents), /start_time|end_time|item_id/);
});

test("expose the appropriate discovery fields for each entity", async () => {
  const { EntitySearch } = await vite.ssrLoadModule("/src/entities/EntitySearch.tsx");
  const user = render(EntitySearch, { kind: "user" });
  const item = render(EntitySearch, { kind: "item" });
  assert.match(user, /用户名.*国家或地区.*城市.*标签.*场景/);
  assert.match(item, /标题关键词.*类目.*标签.*场景/);
  assert.doesNotMatch(user, /标题关键词|类目/);
  assert.doesNotMatch(item, /用户名|城市/);
});

test("version comparison preserves false, zero, missing fields and algorithm order", async () => {
  const { differences, VersionDiff } = await vite.ssrLoadModule("/src/shared/PublicationHistory.tsx");
  const before = { source: { enabled: false, timeout: 0 }, order: ["hot", "new"] };
  const after = { order: ["new", "hot"], source: { enabled: true } };
  assert.deepEqual(differences(before, after).map((d) => d.field), ["order", "source.enabled", "source.timeout"]);
  const html = render(VersionDiff, { before, after });
  for (const value of ["false", "未设置", "source.timeout"]) assert.ok(html.includes(value));
});

test("a stale peer must not appear synchronized against a newer revision", async () => {
  const { ReplicaSummary } = await vite.ssrLoadModule("/src/serving/ReplicaStatus.tsx");
  const peer = { available: true, managed: true, synchronized: true };
  const html = render(ReplicaSummary, { individual: true, replicas: [
    { ...peer, desired: 3, current: 3 }, { ...peer, desired: 4, current: 4 }, { available: false }
  ] });
  assert.match(html, /待同步 · r3 \/ r4/);
  assert.match(html, /已同步 · r4 \/ r4/);
  assert.match(html, /不可达/);
});
