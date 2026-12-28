import { api } from "../shared/api";
import type { Release, Releases, Run, Selection, Target, Training } from "./types";

const root = "/api/models";

export const models = {
  catalog: `${root}/features`,
  runtime: `${root}/runtime`,
  runs: `${root}/training`,
  releases: (target: Target) => `${root}/releases/global?target_type=${target}`,
  train: (target: Target, training: Training, selected: Selection) =>
    api<Run>(`${root}/training`, {
      method: "POST",
      body: { ...training, target_type: target, feature_selection: selected },
    }),
  deploy: (target: Target, release: Release, rollback: boolean) => {
    const { scene, version } = release;
    const body = rollback
      ? { scene, target_version: version, target_type: target }
      : { scene, version, target_type: target };
    return api<Releases>(`${root}/releases/${rollback ? "rollback" : "publish"}`, { method: "POST", body });
  },
};
