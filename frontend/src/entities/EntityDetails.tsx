import { t } from "../i18n";
import { useEffect, useRef, useState } from "react";
import { LoadingState } from "../shared/Page";
import { useResource } from "../shared/useResource";

export type Entity = Record<string, unknown>;
const labels: Record<string, string> = {
  id: t("标识"),
  title: t("标题"),
  name: t("名称"),
  scene: t("场景"),
  category: t("类目"),
  subcategory: t("子类目"),
  weight: t("权重"),
  status: t("状态码"),
  pubTime: t("发布时间"),
  expireTime: t("过期时间"),
  modifyTime: t("修改时间"),
  loginTime: t("登录时间"),
  registerTime: t("注册时间"),
  tags: t("标签"),
  age: t("年龄"),
  city: t("城市"),
  country: t("国家"),
  gender: t("性别码"),
  deviceId: t("设备 ID"),
  phone: t("手机号"),
  extFields: t("扩展属性"),
};

export function displayValue(key: string, value: unknown): string {
  if (value == null || value === "") return "—";
  if (key.endsWith("Time") && Number(value) > 0) {
    const date = new Date(Number(value) * 1000);
    if (!isNaN(date.getTime())) return date.toLocaleString();
  }
  if (Array.isArray(value)) return value.map((v) => displayValue("", v)).join("、") || "—";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function attributes(value: unknown): Entity | undefined {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) : value;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Entity;
  } catch {
    // Some older producers send plain text.
  }
}

export function EntityDetails({ entity }: { entity: Entity }) {
  const extra = attributes(entity.extFields);
  const keys = [...new Set([...Object.keys(labels), ...Object.keys(entity)])].filter(
    (key) => Object.hasOwn(entity, key) && !(key === "extFields" && extra),
  );
  return (
    <div className="entity-details">
      <dl>
        {keys.map((key) => (
          <div key={key}>
            <dt>{labels[key] ?? key}</dt>
            <dd>{displayValue(key, entity[key])}</dd>
          </div>
        ))}
      </dl>
      {extra && Object.keys(extra).length > 0 && (
        <>
          <h3>{t("扩展属性")}</h3>
          <dl>
            {Object.entries(extra).map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{displayValue("", value)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <details>
        <summary>{t("原始 JSON")}</summary>
        <pre className="entity-json">{JSON.stringify(entity, null, 2)}</pre>
      </details>
    </div>
  );
}

type Lookup = { kind: "user" | "item"; id: string };
function EntityDialog({ id, kind, close }: Lookup & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = kind === "user" ? t("用户详情") : t("物品详情");
  const { data, error } = useResource<Entity>(`/api/entities/${kind}s/${encodeURIComponent(id)}`);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog ref={ref} className="item-dialog" aria-label={title} onClose={close}>
      <div className="panel-title">
        <span>
          {title} · {id}
        </span>
        <button className="refresh" onClick={() => ref.current?.close()}>
          {t("关闭")}
        </button>
      </div>
      {data ? <EntityDetails entity={data} /> : <LoadingState error={error}>{t("正在查询…")}</LoadingState>}
    </dialog>
  );
}

export function EntityLink({ id, kind }: Lookup) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="text-action" onClick={() => setOpen(true)}>
        {id}
      </button>
      {open && <EntityDialog id={id} kind={kind} close={() => setOpen(false)} />}
    </>
  );
}

export function ItemLink({ id }: { id: string }) {
  return <EntityLink kind="item" id={id} />;
}
