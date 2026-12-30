import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const { addChannel, bindChannelChange, changeLink, connections, initialChannel, removeChannel } =
  await vite.ssrLoadModule("/src/serving/topology.ts");

function fixture() {
  const trigger = { name: "requestTrigger", type: "RequestTrigger", connected: true, required: true };
  const list = { name: "recall:*", type: "List<ScoreResult>", connected: true, required: false };
  const components = [];
  const nodes = [];
  function node(name, type, inputs, outputs, content = {}, reusable = false) {
    const template = { name, clazz: "item." + type, content, open: true, timeout: 200 };
    components.push({ type: template.clazz, template, inputs, outputs, reusable });
    nodes.push(template);
    return template;
  }
  node("user_trigger", "trigger", [], [trigger]);
  const i2i = node(
    "original",
    "i2i",
    [trigger],
    [list],
    { tableName: "item-cf", recallType: "item_cf", size: 100 },
    true,
  );
  node(
    "optional",
    "u2i",
    [{ ...trigger, required: false, connected: false }],
    [list],
    { tableName: "user-cf", recallType: "user_cf" },
    true,
  );
  const combine = node("combine", "combine", [list, trigger], [], { recallTypes: ["item_cf", "user_cf"] });
  node("rank", "rank", [], [], {
    scoreStrategy: {
      channels: [
        { name: "item_cf", weight: 2 },
        { name: "user_cf", weight: 1 },
      ],
    },
  });
  node("operation", "operation", [], [], {
    channelRatios: { item_cf: 0.4, user_cf: 0.6 },
    randomInsertRatios: { item_cf: 0.1 },
  });
  const edges = ["original", "optional"].flatMap((name) => [
    { from: "user_trigger", to: name },
    { from: name, to: "combine" },
  ]);
  return { graph: { nodes, edges }, catalog: { target: "item", components, maxNodes: 64 }, i2i, combine };
}
const content = (graph, name) => graph.nodes.find((n) => n.name === name).content;
test("copying I2I keeps the original intact and updates weights, quotas and bindings", () => {
  const { graph, catalog, i2i } = fixture();
  const input = { ...initialChannel(graph, i2i), name: "extra", channel: "swing", table: "swing-items" };
  const next = addChannel(graph, catalog, i2i, input, true);
  assert.deepEqual(content(next, "extra"), { tableName: "swing-items", recallType: "swing", size: 100 });
  assert.deepEqual(next.edges.slice(-2), [
    { from: "user_trigger", to: "extra" },
    { from: "extra", to: "combine" },
  ]);
  assert.equal(content(next, "combine").recallTypes.at(-1), "swing");
  assert.deepEqual(content(next, "rank").scoreStrategy.channels.at(-1), { name: "swing", weight: 2 });
  assert.equal(content(next, "operation").channelRatios.swing, 0.4);
  assert.deepEqual(content(next, "operation").randomInsertRatios, { item_cf: 0.1 });
  assert.deepEqual(graph, fixture().graph);
  assert.throws(() => addChannel(next, catalog, i2i, input, true), /名称重复/);
  assert.throws(() => addChannel(next, catalog, i2i, { ...input, name: "another" }, true), /通道已存在/);
  assert.deepEqual(removeChannel(next, catalog, next.nodes.at(-1)), graph);
});
test("a reusable template creates a distinct instance with compatible links and bounded cardinality", () => {
  const { graph, catalog, i2i, combine } = fixture();
  const input = initialChannel(graph, i2i);
  const next = addChannel(graph, catalog, i2i, input, false);
  assert.equal(next.nodes.length, graph.nodes.length + 1);
  assert.deepEqual(next.edges.slice(-2), [
    { from: "user_trigger", to: input.name },
    { from: input.name, to: "combine" },
  ]);
  assert.throws(() => addChannel(graph, catalog, combine, input, false), /一个实例/);
  assert.throws(() => addChannel(graph, { ...catalog, maxNodes: graph.nodes.length }, i2i, input, false), /上限/);
  assert.throws(() => removeChannel(graph, catalog, combine), /只能移除/);
  const one = removeChannel(graph, catalog, i2i);
  assert.throws(() => removeChannel(one, catalog, one.nodes[1]), /至少保留/);
});
test("editing a channel preserves reference order and isolates the source graph", () => {
  const { graph, catalog, i2i } = fixture();
  const draft = structuredClone(graph);
  content(draft, "original").recallType = "new_name";
  const next = bindChannelChange(graph, draft, i2i.name);
  assert.deepEqual(content(next, "combine").recallTypes, ["new_name", "user_cf"]);
  assert.equal(content(next, "rank").scoreStrategy.channels[0].name, "new_name");
  assert.deepEqual(Object.keys(content(next, "operation").channelRatios), ["new_name", "user_cf"]);
  assert.deepEqual(content(next, "operation").randomInsertRatios, { new_name: 0.1 });
  const cleaned = removeChannel(next, catalog, next.nodes[1]);
  assert.deepEqual(content(cleaned, "operation").randomInsertRatios, {});
  assert.deepEqual(graph, fixture().graph);
  content(draft, "original").recallType = "user_cf";
  assert.throws(() => bindChannelChange(graph, draft, i2i.name), /通道已存在/);
});
test("lock required inputs and the last path to combine, allow optional dependencies", () => {
  const { graph, catalog, i2i } = fixture();
  const choices = connections(graph, catalog, i2i);
  assert.equal(choices.length, 2);
  assert.ok(choices.every((c) => c.existing && c.reason));
  assert.throws(() => changeLink(graph, catalog, graph.edges[0], true), /依赖 requestTrigger/);
  assert.throws(() => changeLink(graph, catalog, graph.edges[1], true), /失去下游/);
  const edge = { from: "user_trigger", to: "optional" };
  const next = changeLink(graph, catalog, edge, true);
  assert.equal(next.edges.length, 3);
  assert.equal(changeLink(next, catalog, edge, false).edges.length, 4);
  assert.throws(() => changeLink(graph, catalog, edge, false), /已存在/);
});
test("reject incompatible port types, nonexistent sources and cycles", () => {
  const { graph, catalog } = fixture();
  const edge = { from: "user_trigger", to: "optional" };
  const next = changeLink(graph, catalog, edge, true);
  catalog.components[2].inputs[0].type = "Different";
  assert.throws(() => changeLink(next, catalog, edge, false), /端口不匹配/);
  assert.throws(() => changeLink(next, catalog, { ...edge, from: "missing" }, false), /端口不匹配/);
  catalog.components[0].inputs = catalog.components[3].inputs;
  assert.throws(() => changeLink(graph, catalog, { from: "original", to: "user_trigger" }, false), /环路/);
});
