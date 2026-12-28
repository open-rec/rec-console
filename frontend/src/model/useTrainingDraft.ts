import { useState } from "react";
import { featureRoles, type Catalog, type Target, type Selection, type Training, type Release } from "./types";

export function useTrainingDraft(target: Target, catalog?: Catalog) {
  const [selections, setSelections] = useState<Record<string, Selection>>({});
  const [training, setTraining] = useState<Training>(() => ({
    model_type: "lr",
    business_date: new Date().toISOString().slice(0, 10),
    revision: `r${Date.now()}`,
    scene: "global",
    epochs: 5,
    batch_size: 256,
    validation_ratio: 0.2,
    min_auc: 0,
    factor_dim: 8,
  }));
  const key = `${training.model_type}:${target}`;
  const supported = (catalog?.training_models || catalog?.models)?.[training.model_type]?.[target];
  const defaults = { user: supported?.user ?? [], candidate: supported?.candidate ?? [] };
  const selected = selections[key] ?? defaults;
  function reset() {
    setSelections({ ...selections, [key]: defaults });
  }
  function toggle(role: keyof Selection, id: string, checked: boolean) {
    setSelections({
      ...selections,
      [key]: {
        ...selected,
        [role]: checked ? [...(selected[role] || []), id] : (selected[role] || []).filter((value) => value !== id),
      },
    });
  }
  function copy(release: Release) {
    if (!release.feature_selection) return;
    setTraining({
      ...training,
      epochs: Number(release.training_config?.epochs ?? training.epochs),
      batch_size: Number(release.training_config?.batch_size ?? training.batch_size),
      validation_ratio: Number(release.training_config?.validation_ratio ?? training.validation_ratio),
      factor_dim: Number(release.training_config?.factor_dim ?? training.factor_dim),
      min_auc: Number(release.training_config?.min_auc ?? training.min_auc),
      model_type: release.model_type,
      scene: (release.training_config?.scene as string) || release.scene,
      revision: `r${Date.now()}`,
    });
    setSelections({ ...selections, [`${release.model_type}:${target}`]: release.feature_selection });
  }
  const unsupported =
    supported &&
    featureRoles.some((role) => (selected[role] || []).some((id) => !(supported[role] || []).includes(id)));
  return { training, setTraining, selected, supported, unsupported, toggle, reset, copy };
}
export type TrainingDraft = ReturnType<typeof useTrainingDraft>;
