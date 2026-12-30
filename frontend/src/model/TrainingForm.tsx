import { t } from "../i18n";
import { Field, NumberField } from "../shared/Controls";
import { FeatureSelector } from "./FeatureSelector";
import type { Catalog, Kind, Selection, Training } from "./types";
import type { TrainingDraft } from "./useTrainingDraft";
type Props = {
  catalog?: Catalog;
  draft: TrainingDraft;
  busy: boolean;
  train: (training: Training, selected: Selection) => Promise<void>;
};
export function TrainingForm({ catalog, draft, busy, train }: Props) {
  const { training, setTraining, selected, unsupported, supported } = draft;
  const ready = !busy && !!supported && !unsupported && selected.user.length > 0 && selected.candidate.length > 0;
  return (
    <form
      className="panel config-panel"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready) void train(training, selected);
      }}
    >
      <div className="panel-title">
        <span>{t("创建离线训练任务")}</span>
        <small>{t("生成版本后手动部署")}</small>
      </div>
      <fieldset disabled={busy} className="model-training-fields">
        <div className="config-grid">
          <Field label={t("模型类型")}>
            <select
              value={training.model_type}
              onChange={(event) => setTraining({ ...training, model_type: event.target.value as Kind })}
            >
              <option value="lr">LR</option>
              <option value="fm">FM</option>
              <option value="lightgbm">LightGBM</option>
            </select>
          </Field>
          <Field label={t("业务日期")}>
            <input
              type="date"
              required
              value={training.business_date}
              onChange={(event) => setTraining({ ...training, business_date: event.target.value })}
            />
          </Field>
          <Field label={t("版本修订号")}>
            <input
              required
              pattern="r[0-9]{3,}"
              title={t("例如 r001")}
              value={training.revision}
              onChange={(event) => setTraining({ ...training, revision: event.target.value })}
            />
          </Field>
          <Field label={t("训练场景范围")} hint={t("global 使用全部场景，部署对该排序目标全局生效")}>
            <input
              required
              value={training.scene}
              onChange={(event) => setTraining({ ...training, scene: event.target.value })}
            />
          </Field>

          <NumberField
            label={t("训练轮数")}
            min={1}
            max={100}
            value={training.epochs}
            onChange={(epochs) => setTraining({ ...training, epochs })}
          />
          <NumberField
            label={t("批量大小")}
            min={1}
            max={65536}
            value={training.batch_size}
            onChange={(batch_size) => setTraining({ ...training, batch_size })}
          />
          <NumberField
            label={t("验证集比例")}
            min={0.01}
            max={0.99}
            step="any"
            value={training.validation_ratio}
            onChange={(validation_ratio) => setTraining({ ...training, validation_ratio })}
          />
          <NumberField
            label={t("最低 AUC")}
            min={0}
            max={1}
            step="any"
            value={training.min_auc}
            onChange={(min_auc) => setTraining({ ...training, min_auc })}
          />
          {training.model_type === "fm" && (
            <NumberField
              label={t("FM 隐向量维度")}
              min={1}
              max={256}
              value={training.factor_dim}
              onChange={(factor_dim) => setTraining({ ...training, factor_dim })}
            />
          )}
        </div>
        <FeatureSelector catalog={catalog} {...draft} />
      </fieldset>
      {unsupported && (
        <p role="alert">
          {t("复制的版本包含当前不再支持的特征，请重新选择配置。")}
          <button type="button" onClick={draft.reset}>
            {t("恢复默认特征")}
          </button>
        </p>
      )}
      <div className="config-actions">
        <span>{t("用户和候选各选至少一个特征。动态特征按需选择。")}</span>
        <button className="primary" disabled={!ready} type="submit">
          {busy ? t("提交中…") : t("开始训练")}
        </button>
      </div>
    </form>
  );
}
