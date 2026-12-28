import type { ReactNode } from "react";

export function Field({ label, children, hint }: { label: ReactNode; children: ReactNode; hint?: string }) {
  return (
    <label className="form-field">
      {label}
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

type NumberProps = {
  label: string;
  value: number;
  min: number;
  max?: number;
  step?: number | "any";
  onChange: (value: number) => void;
};

export function NumberField({ label, value, min, max, step, onChange }: NumberProps) {
  return (
    <Field label={label}>
      <input
        required
        type="number"
        min={min}
        max={max}
        step={step}
        value={Number.isNaN(value) ? "" : value}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
    </Field>
  );
}

type TableProps = { label: string; columns: string[]; empty?: string; children: ReactNode };

export function DataTable({ label, columns, children, empty }: TableProps) {
  return (
    <div className="table-scroll">
      <table className="data-table" aria-label={label}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column} scope="col">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {empty ? (
            <tr>
              <td className="empty" colSpan={columns.length}>
                {empty}
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}
