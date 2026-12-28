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
const { api } = await vite.ssrLoadModule("/src/shared/api.ts");

test("serialize JSON once, forward aborts and handle empty responses", async (t) => {
  const controller = new AbortController();
  t.mock.method(globalThis, "fetch", async (path, options) => {
    assert.equal(path, "/test");
    assert.equal(options.method, "PATCH");
    assert.equal(options.signal, controller.signal);
    assert.equal(options.headers["Content-Type"], "application/json");
    assert.equal(options.body, '{"enabled":false}');
    return new Response(null, { status: 204 });
  });
  assert.equal(
    await api("/test", { method: "PATCH", signal: controller.signal, body: { enabled: false } }),
    undefined,
  );
});

test("render FastAPI field errors without leaking the submitted object", async (t) => {
  const detail = [{ loc: ["body", "config", "retries"], msg: "out of range", input: "private" }];
  t.mock.method(globalThis, "fetch", async () => Response.json({ detail }, { status: 422 }));
  await assert.rejects(api("/test"), { message: "config.retries · out of range" });
});

test("show string errors, HTTP status for non-JSON failures and invalid success bodies", async (t) => {
  const replies = [
    Response.json({ detail: "bad revision" }, { status: 400 }),
    new Response("<html>Gateway</html>", { status: 502 }),
    new Response("invalid"),
  ];
  t.mock.method(globalThis, "fetch", async () => replies.shift());
  await assert.rejects(api("/test"), /bad revision/);
  await assert.rejects(api("/test"), /502/);
  await assert.rejects(api("/test"), /数据格式/);
});

test("distinguish an aborted read from network failure", async (t) => {
  const controller = new AbortController();
  controller.abort();
  t.mock.method(globalThis, "fetch", async (_path, { signal }) => {
    throw signal?.reason ?? new TypeError();
  });
  await assert.rejects(api("/test", { signal: controller.signal }), { name: "AbortError" });
  await assert.rejects(api("/test"), /无法连接/);
});

test("render an accessible error and a single non-submit refresh button", async () => {
  const { Notice, RefreshButton } = await vite.ssrLoadModule("/src/shared/Page.tsx");
  const notice = renderToStaticMarkup(createElement(Notice, { error: "请求失败", message: "已更新" }));
  assert.match(notice, /role="alert"/);
  assert.match(notice, /请求失败/);
  assert.doesNotMatch(notice, /已更新/);
  const button = renderToStaticMarkup(createElement(RefreshButton, { disabled: true, onClick() {} }, "重试"));
  assert.match(button, /^<button [^>]*type="button"[^>]*disabled[^>]*>↻ 重试<\/button>$/);
});

test("select the first enabled page in either mode and handle catalog version skew", async () => {
  const { ConsoleShell } = await vite.ssrLoadModule("/src/App.tsx");
  const render = (mode, features, catalog) =>
    renderToStaticMarkup(createElement(ConsoleShell, { config: { mode, features, catalog } }));
  const standalone = render("standalone", { entities: true, monitor: true, serving: true });
  assert.match(standalone, /class="entity-query|class="panel entity-query/);
  assert.equal(standalone.match(/aria-disabled="true"/g).length, 4);
  const features = { recall: true, airflow: true, dag: true };
  for (const catalog of [undefined, { version: 2 }]) {
    assert.match(render("cluster", features, catalog), /工作流目录不可用/);
  }
  const catalog = { version: 1, indexes: { hot: "热门" }, groups: [], limits: {} };
  assert.match(render("cluster", features, catalog), /召回索引管理/);
  assert.match(render("cluster", { airflow: true, dag: true }, catalog), /正在读取 Airflow 任务/);
});

test("assemble edits without changing the original graph or touching unrelated nodes", async () => {
  const { patchNode, assembleGraph, operationPreset } = await vite.ssrLoadModule("/src/serving/draft.ts");
  const graph = {
    edges: [{ from: "recall", to: "operation" }],
    nodes: [
      { name: "recall", timeout: 60 },
      { name: "operation", timeout: 40, content: {} },
    ],
  };
  const draft = patchNode(graph, "recall", { timeout: 120 });
  const preset = operationPreset('{"channelRatios":{"hot":1}}', "BalancedDiversityOperationRule");
  const assembled = assembleGraph(draft, "operation", JSON.stringify(preset));
  assert.equal(assembled.nodes[0].timeout, 120);
  assert.equal(assembled.nodes[1].content.diversifySlots, 2);
  assert.equal(graph.nodes[0].timeout, 60);
  assert.deepEqual(graph.nodes[1].content, {});
  assert.equal(assembled.edges, graph.edges);
  const reset = operationPreset(JSON.stringify(preset), "WeightedChannelOperationRule");
  assert.equal(reset.diversifySlots, 0);
  assert.deepEqual(reset.channelRatios, { hot: 1 });
  assert.throws(() => assembleGraph(graph, "operation", "{"), SyntaxError);
  for (const timeout of [0, -1, 1.2, NaN]) {
    assert.throws(() => assembleGraph(patchNode(graph, "recall", { timeout }), "operation", "{}"), /recall/);
  }
});

test("model deployment and rollback preserve target, scene and the distinct version keys", async (t) => {
  const { models } = await vite.ssrLoadModule("/src/model/client.ts");
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push([url, options.method, JSON.parse(options.body)]);
    return Response.json({});
  });
  const release = { scene: "home", version: "r123", target_type: "user" };
  await models.deploy("user", release, false);
  await models.deploy("user", release, true);
  assert.deepEqual(calls, [
    ["/api/models/releases/publish", "POST", { scene: "home", target_type: "user", version: "r123" }],
    ["/api/models/releases/rollback", "POST", { scene: "home", target_type: "user", target_version: "r123" }],
  ]);
});

test("render the empty state for the current model target and the shared accessible table", async () => {
  const { TrainingRuns } = await vite.ssrLoadModule("/src/model/TrainingRuns.tsx");
  const { DataTable, NumberField } = await vite.ssrLoadModule("/src/shared/Controls.tsx");
  const runs = [{ dag_run_id: "other-target", conf: { target_type: "item" } }];
  const history = renderToStaticMarkup(createElement(TrainingRuns, { target: "user", runs }));
  assert.match(history, /暂无训练任务/);
  assert.doesNotMatch(history, /other-target/);
  const table = renderToStaticMarkup(
    createElement(DataTable, { label: "features", columns: ["ID", "Name"], empty: "no results" }),
  );
  assert.match(table, /aria-label="features"/);
  assert.equal(table.match(/scope="col"/g).length, 2);
  assert.match(table, /colSpan="2">no results/i);
  const field = renderToStaticMarkup(
    createElement(NumberField, { label: "重试", value: NaN, min: 0, max: 2, onChange() {} }),
  );
  assert.match(field, /value=""/);
  assert.doesNotMatch(field, /NaN/);
});

test("compose the training and serving pages with the shared controls", async () => {
  const { ConsoleShell } = await vite.ssrLoadModule("/src/App.tsx");
  for (const [page, title] of [
    ["model", "创建离线训练任务"],
    ["serving", "实验发布与回滚"],
  ]) {
    const html = renderToStaticMarkup(
      createElement(ConsoleShell, { config: { mode: "cluster", features: { [page]: true } } }),
    );
    assert.ok(html.includes(title));
    assert.doesNotMatch(html, /<dialog/);
  }
});
