import { t } from "../i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../shared/api";
import { useConfirm } from "../shared/ConfirmDialog";
import { serving, type Snapshot, type ExperimentRuntime } from "./client";
import { assembleGraph, operationPreset, patchNode } from "./draft";
import type { GraphEdge, GraphNode, ServingGraph } from "./graph";

import {
  addChannel,
  removeChannel,
  changeLink,
  bindChannelChange,
  type Catalog,
  type NewChannel,
  type Target,
} from "./topology";

export function useServingGraph(target: Target) {
  const [catalog, setCatalog] = useState<Catalog>();
  const confirm = useConfirm();
  const [experiment, setExperiment] = useState("default");
  const [experiments, setExperiments] = useState<Record<string, ExperimentRuntime>>({});
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [baseline, setBaseline] = useState<ServingGraph>();
  const [selected, setSelected] = useState("");
  const [content, setContent] = useState("{}");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const request = useRef<AbortController | null>(null);
  const graph = snapshot?.graph;
  const node = graph?.nodes.find((item) => item.name === selected);

  function select(node: GraphNode | undefined) {
    setSelected(node?.name ?? "");
    setContent(JSON.stringify(node?.content ?? {}, null, 2));
    setError("");
  }

  const load = useCallback(
    async (preferred = "") => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      setLoading(true);
      setError("");
      try {
        const [result, components] = await Promise.all([
          serving.read(target, experiment, controller.signal),
          serving.catalog(target, controller.signal),
        ]);
        if (controller.signal.aborted) return;
        setCatalog(components);
        const nodes = result.graph.nodes;
        select(nodes.find((item) => item.name === preferred) ?? nodes[0]);
        setBaseline(result.graph);
        setSnapshot(result);
        if (result.experiments) setExperiments(result.experiments);
      } catch (reason) {
        if (!controller.signal.aborted) {
          setSnapshot(null);
          setError(errorMessage(reason, t("无法读取在线 Serving Graph")));
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [experiment, target],
  );
  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load]);

  function switchExperiment(name: string) {
    if (experiment === name) return;
    request.current?.abort();
    setSnapshot(null);
    select(undefined);
    setLoading(true);
    setMessage("");
    setExperiment(name);
  }

  function draft() {
    if (!graph) throw new Error(t("运行图未加载"));
    return bindChannelChange(graph, assembleGraph(graph, selected, content), selected);
  }

  function edit(change: (current: ServingGraph, catalog: Catalog) => ServingGraph, focus: string, note: string) {
    if (!snapshot || !catalog) return false;
    try {
      const next = change(draft(), catalog);
      setSnapshot({ ...snapshot, graph: next });
      select(next.nodes.find((n) => n.name === focus));
      setMessage(note);
      return true;
    } catch (reason) {
      setMessage("");
      setError(errorMessage(reason));
      return false;
    }
  }

  function addNode(source: GraphNode, input: NewChannel, copy: boolean) {
    return edit(
      (current, catalog) =>
        addChannel(current, catalog, copy ? current.nodes.find((n) => n.name === source.name)! : source, input, copy),
      input.name,
      t("已添加召回节点并同步合并及权重配置，发布前请检查召回表和策略。"),
    );
  }

  async function removeNode() {
    if (
      !node ||
      !(await confirm({
        action: t("移除节点"),
        target: node.name,
        description: t("同时清理关联连线、召回通道、融合权重和运营配额。发布前可重新读取运行图撤销。"),
        danger: true,
      }))
    )
      return;
    edit(
      (current, catalog) =>
        removeChannel(
          current,
          catalog,
          current.nodes.find((n) => n.name === node.name)!,
        ),
      "combine",
      t("已从草稿移除节点和通道引用"),
    );
  }

  function toggleEdge(edge: GraphEdge, existing: boolean) {
    edit(
      (current, catalog) => changeLink(current, catalog, edge, existing),
      selected,
      existing ? t("已移除可选依赖") : t("已添加兼容依赖"),
    );
  }

  function selectNode(name: string) {
    if (!snapshot || name === selected) return;
    try {
      const next = draft();
      setSnapshot({ ...snapshot, graph: next });
      select(next.nodes.find((n) => n.name === name));
      setMessage("");
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  function updateNode(patch: Partial<GraphNode>) {
    setMessage("");
    if (snapshot) setSnapshot({ ...snapshot, graph: patchNode(snapshot.graph, selected, patch) });
  }

  function applyContent(rule?: string) {
    try {
      const next = rule ? operationPreset(content, rule) : JSON.parse(content);
      if (!snapshot) return;
      const patched = patchNode(snapshot.graph, selected, { content: next });
      setSnapshot({ ...snapshot, graph: bindChannelChange(snapshot.graph, patched, selected) });
      if (rule) setContent(JSON.stringify(next, null, 2));
      setMessage(rule ? t("operation 策略已切换为 {0}", rule) : t("{0} 节点配置已暂存", selected));
      setError("");
    } catch (reason) {
      setError(errorMessage(reason));
    }
  }

  async function execute(action: () => Promise<string>, next = experiment) {
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await action();
      if (next === experiment) await load(selected);
      else switchExperiment(next);
      setMessage(result);
      return true;
    } catch (reason) {
      setMessage("");
      setError(errorMessage(reason));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function validate() {
    setError("");
    setMessage("");
    setSaving(true);
    try {
      const assembled = draft();
      const report = await serving.validate(target, assembled);
      setMessage(t("服务端编译通过 · {0} 个节点 · {1} 条连线 · 尚未发布", report.nodes, report.edges));
      return assembled;
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setSaving(false);
    }
  }

  async function publish(trigger: HTMLButtonElement) {
    const assembled = await validate();
    if (!assembled) return;
    const enabled = experiment === "default" || experiments[experiment]?.enabled;
    if (
      !(await confirm({
        action: t("发布方案"),
        target: experiment,
        description: enabled
          ? t("验证通过后，已配置的路由将使用这张完整运行图。")
          : t("将保存完整运行图。启用后可用于在线实验或手动路由。"),
      }))
    ) {
      // Server-side validation temporarily disables the trigger before the dialog opens.
      trigger.focus({ preventScroll: true });
      return;
    }
    await execute(async () => {
      const result = await serving.publish(target, experiment, assembled, snapshot?.checksum);
      return t("Serving Graph {0} 已发布到方案 {1}{2}", result.version, experiment, enabled ? t("并生效") : t("，启用后可配置流量"));
    });
  }

  async function rollback(version: string) {
    if (
      !(await confirm({
        action: t("回滚方案"),
        target: `${experiment} / ${version}`,
        description: t("将重新激活此版本，当前未发布的更改会被覆盖。"),
        danger: true,
      }))
    )
      return;
    await execute(async () => {
      await serving.rollback(target, experiment, version, snapshot?.checksum);
      return t("方案 {0} 已回滚到 {1}", experiment, version);
    });
  }

  function createExperiment(name: string) {
    return execute(async () => {
      await serving.create(name);
      return t("方案 {0} 已创建，发布 Serving Graph 后可启用流量", name);
    }, name);
  }

  async function setExperimentEnabled(name: string, enabled: boolean) {
    if (
      !(await confirm({
        action: enabled ? t("启用方案") : t("关闭方案"),
        target: name,
        description: enabled
          ? t("启用后可用于在线实验。手动路由需要单独预热。")
          : t("匹配该方案的请求将使用当前的回退方案。"),
        danger: !enabled,
      }))
    )
      return;
    await execute(async () => {
      await serving.enable(name, enabled);
      return t("方案 {0} 已{1}", name, enabled ? t("启用") : t("关闭"));
    });
  }

  async function deleteExperiment(name: string) {
    if (
      !(await confirm({
        action: t("删除方案"),
        target: name,
        description: t("从 rec-server 运行时移除方案，历史发布记录仍会保留。"),
        danger: true,
      }))
    )
      return;
    await execute(
      async () => {
        await serving.remove(name);
        return t("方案 {0} 已从 Runtime 删除", name);
      },
      name === experiment ? "default" : experiment,
    );
  }

  return {
    experiment,
    experiments,
    snapshot,
    baseline: snapshot ? baseline : undefined,
    selected,
    graph,
    node,
    content,
    setContent: (next: string) => {
      setContent(next);
      setMessage("");
    },
    error,
    message,
    busy: saving || loading,
    refresh: () => load(selected),
    switchExperiment,
    createExperiment,
    setExperimentEnabled,
    deleteExperiment,
    catalog,
    selectNode,
    addNode,
    removeNode,
    toggleEdge,
    validate,
    updateNode,
    applyContent,
    publish,
    rollback,
  };
}
export type GraphController = ReturnType<typeof useServingGraph>;
