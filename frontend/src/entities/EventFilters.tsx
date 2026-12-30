import { t } from "../i18n";
import { Field } from "../shared/Controls";
export const eventTypes = {
  click: t("点击"),
  expose: t("曝光"),
  buy: t("购买"),
  collect: t("收藏"),
  stay: t("停留"),
  dislike: t("不感兴趣"),
};
export const initialEvents = { scene: "scene_0", event_type: "click", item_id: "", start: "", end: "" };
export type EventFilters = typeof initialEvents;
export function eventPath(user: string, filters: EventFilters) {
  const params = new URLSearchParams({
    user_id: user.trim(),
    scene: filters.scene.trim(),
    event_type: filters.event_type,
  });
  if (filters.item_id.trim()) params.set("item_id", filters.item_id.trim());
  for (const key of ["start", "end"] as const) {
    if (filters[key]) params.set(key + "_time", String(Math.floor(new Date(filters[key]).getTime() / 1000)));
  }
  return "/api/entities/events?" + params;
}

export function EventFields({ value, set }: { value: EventFilters; set: (v: EventFilters) => void }) {
  return (
    <>
      <Field label={t("场景 Scene")}>
        <input required value={value.scene} onChange={(e) => set({ ...value, scene: e.target.value })} />
      </Field>
      <Field label={t("行为类型 Event Type")}>
        <select value={value.event_type} onChange={(e) => set({ ...value, event_type: e.target.value })}>
          <option value="*">{t("全部常用行为")}</option>
          {Object.entries(eventTypes).map(([key, label]) => (
            <option key={key} value={key}>
              {label} · {key}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t("物品 ID（精确）")}>
        <input
          placeholder={t("留空查全部物品")}
          value={value.item_id}
          onChange={(e) => set({ ...value, item_id: e.target.value })}
        />
      </Field>
      <Field label={t("开始时间（本地）")}>
        <input
          type="datetime-local"
          step="1"
          value={value.start}
          onChange={(e) => set({ ...value, start: e.target.value })}
        />
      </Field>
      <Field label={t("结束时间（本地）")}>
        <input
          type="datetime-local"
          step="1"
          min={value.start || undefined}
          value={value.end}
          onChange={(e) => set({ ...value, end: e.target.value })}
        />
      </Field>
    </>
  );
}
