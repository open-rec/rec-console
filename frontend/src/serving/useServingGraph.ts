import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../shared/api";
import { useConfirm } from "../shared/ConfirmDialog";
import { serving, type Snapshot, type ExperimentRuntime } from "./client";
import { assembleGraph, operationPreset, patchNode } from "./draft";
import type { GraphNode, ServingGraph } from "./graph";

export function useServingGraph() {
  const confirm = useConfirm();
  const [experiment, setExperiment] = useState("default");
  const [experiments, setExperiments] = useState<Record<string, ExperimentRuntime>>({});
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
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
        const result = await serving.read(experiment, controller.signal);
        if (controller.signal.aborted) return;
        const nodes = result.graph.nodes;
        select(nodes.find((item) => item.name === preferred) ?? nodes[0]);
        setSnapshot(result);
        if (result.experiments) setExperiments(result.experiments);
      } catch (reason) {
        if (!controller.signal.aborted) {
          setSnapshot(null);
          setError(errorMessage(reason, "无法读取在线 Serving Graph"));
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [experiment],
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

  function updateNode(patch: Partial<GraphNode>) {
    if (snapshot) setSnapshot({ ...snapshot, graph: patchNode(snapshot.graph, selected, patch) });
  }

  function applyContent(rule?: string) {
    try {
      const next = rule ? operationPreset(content, rule) : JSON.parse(content);
      updateNode({ content: next });
      if (rule) setContent(JSON.stringify(next, null, 2));
      setMessage(rule ? `operation 策略已切换为 ${rule}` : `${selected} 节点配置已暂存`);
      setError("");
    } catch (reason) {
      setError(`节点 content 不是合法 JSON：${reason}`);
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
      setError(errorMessage(reason));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function publish() {
    if (!graph) return;
    let assembled: ServingGraph;
    try {
      assembled = assembleGraph(graph, selected, content);
    } catch (reason) {
      setError(
        reason instanceof SyntaxError ? `节点 content 不是合法 JSON：${reason.message}` : errorMessage(reason),
      );
      return;
    }
    const enabled = experiments[experiment]?.enabled;
    if (
      !(await confirm({
        action: "发布方案",
        target: experiment,
        description: enabled
          ? "完整运行图将立即接收该方案的在线流量。"
          : "将保存完整运行图，启用方案后开始接收流量。",
      }))
    )
      return;
    await execute(async () => {
      const result = await serving.publish(experiment, assembled);
      return `Serving Graph ${result.version} 已发布到方案 ${experiment}${enabled ? "并生效" : "，启用后开始接收流量"}`;
    });
  }

  async function rollback(version: string) {
    if (
      !(await confirm({
        action: "回滚方案",
        target: `${experiment} / ${version}`,
        description: "将重新激活此版本，当前未发布的更改会被覆盖。",
        danger: true,
      }))
    )
      return;
    await execute(async () => {
      await serving.rollback(experiment, version);
      return `方案 ${experiment} 已回滚到 ${version}`;
    });
  }

  function createExperiment(name: string) {
    return execute(async () => {
      await serving.create(name);
      return `方案 ${name} 已创建，发布 Serving Graph 后可启用流量`;
    }, name);
  }

  async function setExperimentEnabled(name: string, enabled: boolean) {
    if (
      !(await confirm({
        action: enabled ? "启用方案" : "关闭方案",
        target: name,
        description: enabled ? "匹配该方案的请求将进入已发布的运行图。" : "匹配该方案的请求将回退到 default。",
        danger: !enabled,
      }))
    )
      return;
    await execute(async () => {
      await serving.enable(name, enabled);
      return `方案 ${name} 已${enabled ? "启用" : "关闭"}`;
    });
  }

  async function deleteExperiment(name: string) {
    if (
      !(await confirm({
        action: "删除方案",
        target: name,
        description: "从 rec-server 运行时移除方案，历史发布记录仍会保留。",
        danger: true,
      }))
    )
      return;
    await execute(
      async () => {
        await serving.remove(name);
        return `方案 ${name} 已从 Runtime 删除`;
      },
      name === experiment ? "default" : experiment,
    );
  }

  return {
    experiment,
    experiments,
    snapshot,
    selected,
    graph,
    node,
    content,
    setContent,
    error,
    message,
    busy: saving || loading,
    refresh: () => load(selected),
    switchExperiment,
    createExperiment,
    setExperimentEnabled,
    deleteExperiment,
    selectNode: (name: string) => select(graph?.nodes.find((item) => item.name === name)),
    updateNode,
    applyContent,
    publish,
    rollback,
  };
}
export type GraphController = ReturnType<typeof useServingGraph>;
