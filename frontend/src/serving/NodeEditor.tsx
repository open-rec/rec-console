import { t } from "../i18n";
import type { GraphController } from "./useServingGraph";
import { Field, NumberField } from "../shared/Controls";
type Props = Pick<GraphController, "node" | "busy" | "content" | "updateNode" | "setContent" | "applyContent">;
export function NodeEditor({ node, busy, content, updateNode, setContent, applyContent }: Props) {
  const selected = node?.name;
  return (
    <div className="panel node-editor">
      <div className="panel-title">
        <span>{t("节点配置")}</span>
        <small>{selected || t("未选择")}</small>
      </div>
      {node ? (
        <fieldset disabled={busy} className="editor-form">
          <Field label={t("节点类")}>
            <input value={node.clazz} readOnly />
          </Field>
          <Field label={t("配置类")}>
            <input value={node.configClazz || "—"} readOnly />
          </Field>
          {selected === "operation" && (
            <div className="operation-presets">
              <span>{t("内置策略")}</span>
              <button onClick={() => applyContent("BalancedDiversityOperationRule")}>{t("排序优先与尾部探索")}</button>
              <button onClick={() => applyContent("SlidingWindowDiversityOperationRule")}>{t("滑窗多样性")}</button>
              <button onClick={() => applyContent("WeightedChannelOperationRule")}>{t("按通道比例分流")}</button>
              <small>
                <code>diversityDimensions</code> {t("和")} <code>channelRatios</code> {t("是参数；")}
                <code>operationName</code> {t("必须填写规则类名。")}
              </small>
            </div>
          )}
          <div className="editor-inline">
            <label className="switch-label">
              <input
                type="checkbox"
                checked={node.open}
                onChange={(event) => updateNode({ open: event.target.checked })}
              />
              {t("启用节点")}
            </label>
            <NumberField
              label={t("超时（ms）")}
              min={1}
              value={node.timeout}
              onChange={(timeout) => updateNode({ timeout })}
            />
          </div>
          <Field label="content JSON">
            <textarea spellCheck={false} value={content} onChange={(event) => setContent(event.target.value)} />
          </Field>
          <button onClick={() => applyContent()}>{t("应用到草稿")}</button>
        </fieldset>
      ) : (
        <div className="empty">{t("请选择节点")}</div>
      )}
    </div>
  );
}
