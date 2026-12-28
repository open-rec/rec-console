import { featureRoles, roleLabels, type Catalog } from "./types";
import type { TrainingDraft } from "./useTrainingDraft";
type Props = Pick<TrainingDraft, "selected" | "supported" | "toggle"> & { catalog?: Catalog };
export function FeatureSelector({ catalog, selected, supported, toggle }: Props) {
  const featureById = new Map(catalog?.features.map((feature) => [feature.id, feature]) || []);
  const families = catalog?.taxonomy.families || [];
  return (
    <div className="feature-selection">
      {featureRoles.map((role) => (
        <fieldset key={role}>
          <legend>
            {roleLabels[role]}（{(selected[role] || []).length}）
          </legend>
          {families.map((family) => {
            const ids = supported?.[role]?.filter((id) => featureById.get(id)?.family === family.id) || [];
            if (!ids.length) return null;
            return (
              <details
                className="feature-family"
                key={family.id}
                open={family.id === "attribute" || family.id === "statistical"}
              >
                <summary>
                  {family.label}
                  <small>{family.description}</small>
                  <span>
                    {ids.filter((id) => (selected[role] || []).includes(id)).length}/{ids.length}
                  </span>
                </summary>
                {ids.map((id) => (
                  <label key={id} title={featureById.get(id)?.description}>
                    <input
                      type="checkbox"
                      checked={(selected[role] || []).includes(id)}
                      onChange={(event) => toggle(role, id, event.target.checked)}
                    />
                    <span>
                      {featureById.get(id)?.name || id}
                      <small>{id}</small>
                    </span>
                  </label>
                ))}
              </details>
            );
          })}
        </fieldset>
      ))}
    </div>
  );
}
