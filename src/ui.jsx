import React, { useEffect, useId, useState } from "react";
import { parseAmount } from "./state.js";
import { haptic } from "./haptics.js";

const show = (v, scale) => (v == null ? "" : (+(v * scale).toFixed(6)).toLocaleString("en-US", { maximumFractionDigits: 6 }));

/** A number box that accepts "10m" or "250k", and explains a value it will not take. */
export function NumberField({ label, unit, value, onChange, limits, scale = 1, whole, plain, optional, disabled, hint }) {
  const id = useId();
  const text = plain ? String(value) : show(value, scale);
  const [draft, setDraft] = useState(text);
  const [note, setNote] = useState("");
  useEffect(() => setDraft(text), [text]);
  const fmt = (v) => (plain ? String(v) : show(v, scale));

  const commit = () => {
    if (draft === text) return;
    if (optional && !draft.trim()) { setNote(""); onChange(null); return; }
    let v = parseAmount(draft) / scale;
    if (!Number.isFinite(v)) { setNote("Type a number, such as 10m or 250k"); setDraft(text); haptic("error"); return; }
    if (whole) v = Math.round(v);
    const [lo, hi] = limits;
    const ok = Math.min(Math.max(v, lo), hi);
    setNote(ok !== v ? `Allowed range is ${fmt(lo)} to ${fmt(hi)}` : "");
    if (ok !== v) haptic("error");
    setDraft(fmt(ok));
    onChange(ok);
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}{unit && <span className="unit"> {unit}</span>}</label>
      <input id={id} type="text" inputMode={scale === 1 && !whole ? "text" : "decimal"} autoComplete="off"
             value={draft} disabled={disabled} placeholder={optional ? "Par" : undefined}
             aria-describedby={note || hint ? `${id}-n` : undefined}
             onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} onBlur={commit}
             onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
      {(note || hint) && <p id={`${id}-n`} className={note ? "field-note bad" : "field-note"} role={note ? "alert" : undefined}>{note || hint}</p>}
    </div>
  );
}

/** One choice out of a few. */
export function Choice({ label, options, value, onChange, disabled, scroll }) {
  return (
    <div className={scroll ? "choice scroll" : "choice"} role="group" aria-label={label}>
      {options.map(([k, text]) => (
        <button key={String(k)} type="button" aria-pressed={value === k} disabled={disabled}
                onClick={() => { if (value !== k) { haptic("select"); onChange(k); } }}>{text}</button>
      ))}
    </div>
  );
}

export function Switch({ label, checked, onChange }) {
  return (
    <label className="switch">
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked}
             onChange={(e) => { haptic("select"); onChange(e.target.checked); }} />
    </label>
  );
}
