import { t } from "../../i18n";
import { useState } from "react";
import type { Definition, Experiment, Routing } from "./types";
import { api, errorMessage } from "../../shared/api";
import { Notice } from "../../shared/Page";
import { root } from "./types";

const defaults: Definition = {
  name: "",
  owner: "",
  hypothesis: "",
  scene: "scene_0",
  attribute: "",
  value: "",
  trafficBps: 1000,
  bWeightBps: 5000,
  a: "default",
  b: "default",
  minUsers: 1000,
  minLiftBps: 0,
  maxP99: 1000,
  hours: 24,
};

type FormProps = {
  initial?: Definition;
  options: string[];
  busy: boolean;
  save: (value: Definition) => void;
  cancel: () => void;
};

export function PlanForm({ initial, options, busy, save, cancel }: FormProps) {
  const [form, set] = useState(initial ?? defaults);
  function field(k: keyof Definition, label: string, min = 1, max = 10000, scale = 1) {
    const numeric = typeof form[k] === "number";
    return (
      <label>
        {label}
        <input
          required={k !== "attribute" && k !== "value"}
          type={numeric ? "number" : "text"}
          min={min / scale}
          max={max / scale}
          step={1 / scale}
          value={numeric ? Number(form[k]) / scale : form[k]}
          onChange={(e) =>
            set({ ...form, [k]: numeric ? Math.round(Number(e.target.value) * scale) : e.target.value })
          }
        />
      </label>
    );
  }
  return (
    <form
      className="panel ab-box"
      onSubmit={(e) => {
        e.preventDefault();
        save(form);
      }}
    >
      <h2>{initial ? t("新建修订") : t("创建实验")} {t("· 猜你喜欢")}</h2>
      <div className="ab-fields">
        {field("name", t("实验名称"))}
        {field("owner", t("负责人"))}
        {field("scene", t("场景"))}
        {field("hypothesis", t("业务假设"))}
        {field("attribute", t("人群参数名（选填）"))}
        {field("value", t("精确匹配值（选填）"))}
      </div>
      <h3>{t("流量与运行图")}</h3>
      <div className="ab-fields">
        {(["a", "b"] as const).map((arm) => (
          <label key={arm}>
            {arm.toUpperCase()} {t("组 Runtime")}
            <select value={form[arm]} onChange={(e) => set({ ...form, [arm]: e.target.value })}>
              {options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
        ))}
        {field("trafficBps", t("总入组率 %"), 1, 10000, 100)}
        {field("bWeightBps", t("B 组占比 %"), 1, 9999, 100)}
      </div>
      <p>
        {t("A 组占")} {100 - form.bWeightBps / 100}% 。
        {form.a === form.b ? t("同一方案用于 A/A 分流校验。") : t("两组将固定当前生效的图版本。")}{" "}
        {t("同一场景的人群范围不能重叠。")}
      </p>
      <h3>{t("观察窗口与推广条件")}</h3>
      <div className="ab-fields">
        {field("hours", t("最短观察时长（小时）"), 1, 2160)}
        {field("minUsers", t("每组最少用户"), 100, 100000000)}
        {field("minLiftBps", t("最小绝对提升（百分点）"), 0, 10000, 100)}
        {field("maxP99", t("P99 上限（毫秒）"), 1, 60000)}
      </div>
      <div className="actions">
        <button type="button" onClick={cancel}>
          {t("取消")}
        </button>
        <button className="primary" disabled={busy || !options.includes(form.a) || !options.includes(form.b)}>
          {t("保存草稿")}
        </button>
      </div>
    </form>
  );
}

export function RoutingPanel({
  row,
  routing,
  options,
  save,
  busy,
}: {
  row?: Experiment;
  routing: Routing;
  options: string[];
  save: (r: Routing) => void;
  busy: boolean;
}) {
  const [user, setUser] = useState("user_0");
  const [probe, setProbe] = useState("user_0");
  const [scene, setScene] = useState(row?.plan.scene ?? "scene_0");
  const [sample, change] = useState(row?.definition.value ?? "");
  const [result, show] = useState("");
  const [error, fail] = useState("");
  const [param, setParam] = useState(routing.param);
  const [fallback, setFallback] = useState(routing.defaultExperiment);
  const [routes, setRoutes] = useState(Object.entries(routing.routes));
  async function preview() {
    if (!row) return;
    const attr = row.definition.attribute;
    show("");
    fail("");
    try {
      const { context: c, matched } = await api<{ context: Record<string, string>; matched: boolean }>(
        root + "/" + row.plan.ab_id + "/preview",
        {
          method: "POST",
          body: { userId: user, scene: row.plan.scene, params: attr ? { [attr]: sample } : {} },
        },
      );
      show(
        [
          matched ? t("命中当前实验") : t("未命中当前实验"),
          c.source,
          c.ab_id,
          c.group_id,
          c.runtime,
          c.graphVersion,
        ]
          .filter(Boolean)
          .join(" · "),
      );
    } catch (e) {
      fail(errorMessage(e));
    }
  }
  return (
    <>
      {row && (
        <section className="panel ab-box">
          <h2>{t("预览线上分流")}</h2>
          <p>
            {row.plan.name} · {row.plan.scene} {t("/ guess · 入组")} {row.definition.trafficBps / 100}{t("% · A / B 为")}{" "}
            {100 - row.definition.bWeightBps / 100}% / {row.definition.bWeightBps / 100}%
          </p>
          <div className="ab-fields">
            <label>
              {t("用户 ID")}
              <input value={user} onChange={(e) => setUser(e.target.value)} />
            </label>
            {row.definition.attribute && (
              <label>
                {row.definition.attribute}
                <input value={sample} onChange={(e) => change(e.target.value)} />
              </label>
            )}
          </div>
          <div className="actions">
            <button onClick={preview}>{t("预览分流")}</button>{t("只读取当前生效规则，不执行推荐或写入曝光")}
          </div>
          <Notice inline message={result} error={error} />
        </section>
      )}
      <section className="panel ab-box">
        <h2>{t("人工路由与默认方案")}</h2>
        <p>{t("显式指定路由的请求不参加随机分流。修改兜底会影响所有未命中的物品推荐请求。")}</p>
        <div className="ab-fields">
          <label>
            {t("路由参数")}
            <input value={param} onChange={(e) => setParam(e.target.value)} />
          </label>
          <label>
            {t("默认方案")}
            <select value={fallback} onChange={(e) => setFallback(e.target.value)}>
              {options.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            {t("预热用户")}
            <input value={probe} onChange={(e) => setProbe(e.target.value)} />
          </label>
          <label>
            {t("预热场景")}
            <input value={scene} onChange={(e) => setScene(e.target.value)} />
          </label>
        </div>
        {routes.map(([v, n], i) => (
          <div className="ab-fields" key={i}>
            <label>
              {t("参数值")}
              <input
                value={v}
                onChange={(e) => setRoutes(routes.map((r, j) => (j === i ? [e.target.value, n] : r)))}
              />
            </label>
            <label>
              {t("方案")}
              <select
                value={n}
                onChange={(e) => setRoutes(routes.map((r, j) => (j === i ? [v, e.target.value] : r)))}
              >
                {options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
            <div className="actions">
              <button onClick={() => setRoutes(routes.filter((_, j) => i !== j))}>{t("删除映射")}</button>
            </div>
          </div>
        ))}
        <div className="actions">
          <button onClick={() => setRoutes([...routes, ["", "default"]])}>{t("添加映射")}</button>
          <button
            className="primary"
            disabled={
              busy ||
              !param.trim() ||
              !probe.trim() ||
              !scene.trim() ||
              routes.some(([v, n]) => !v.trim() || !options.includes(n)) ||
              new Set(routes.map((r) => r[0].trim())).size !== routes.length
            }
            onClick={() =>
              save({
                param,
                defaultExperiment: fallback,
                sampleUser: probe,
                sampleScene: scene,
                routes: Object.fromEntries(routes),
              })
            }
          >
            {t("保存路由")}
          </button>
        </div>
      </section>
    </>
  );
}
