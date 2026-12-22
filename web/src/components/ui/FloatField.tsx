// A field whose label sits inside the box and moves up as the value is typed. Pass the input, select or textarea as the child.
// The label is a real <label> around the control, so clicking it focuses the field and screen readers read it.
import type { ReactNode } from "react";

export function FloatField({ label, error, hint, children }: { label: ReactNode; error?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="fld">
      <label className="fld-box">
        <span className="fld-l">{label}</span>
        {children}
      </label>
      {error ? <span className="err" role="alert">{error}</span> : hint ? <span className="fld-h">{hint}</span> : null}
    </div>
  );
}

/** A row of single-choice chips (a category, a quick date): tap one, tap it again to clear. */
export function ChipPick<T extends string>({ value, options, onPick, label }: { value: T | ""; options: { key: T; label: ReactNode }[]; onPick: (key: T | "") => void; label: string }) {
  return (
    <div className="chip-row" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" className="chip-pick" aria-pressed={value === o.key} onClick={() => onPick(value === o.key ? "" : o.key)}>{o.label}</button>
      ))}
    </div>
  );
}
