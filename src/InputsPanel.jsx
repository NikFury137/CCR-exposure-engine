import React, { useEffect, useState } from "react";
import { EXAMPLES, LIMITS, MAX_SETS, MAX_TRADES, modeOf, nextId, parseAmount } from "./state.js";
import { mm, pct } from "./format.js";

const text = (v, per) => (v === null ? "" : String(+(v / per).toFixed(6)));

/**
 * One number. `per` is what one shown unit is worth, so $ million has per 1e6. A value the engine
 * will not take stays on screen with the reason, and `setError` tells the app not to run.
 */
export function NumberField({ id, name, unit, per = 1, dollars, value, limits, whole, empty, hint, changed, setError, onChange }) {
  const read = (raw) => {
    const t = raw.trim();
    if (!t && empty !== undefined) return { value: null };
    const typed = parseAmount(t);
    if (!Number.isFinite(typed)) return { error: `Enter ${name.toLowerCase()} as a number.` };
    // "10m" means dollars, whatever unit the box shows
    const v = dollars && /[a-z]\s*$/i.test(t) ? typed : typed * per;
    if (whole && v % 1) return { error: `${name} must be a whole number.` };
    const [lo, hi] = limits;
    const slack = 1e-9 * Math.max(1, Math.abs(hi));
    if (v < lo - slack || v > hi + slack) {
      const n = (x) => +(x / per).toFixed(6);
      return { error: `${name} must be between ${n(lo).toLocaleString("en-US")} and ${n(hi).toLocaleString("en-US")} ${unit}. You entered ${t}.` };
    }
    return { value: v };
  };
  const [raw, setRaw] = useState(text(value, per));
  const [error, setOwnError] = useState("");
  useEffect(() => { // the value changed elsewhere, such as by an example or Undo
    const now = read(raw);
    if (now.error || now.value === null || value === null ? now.value !== value : Math.abs(now.value - value) > 1e-9 * Math.max(1, Math.abs(value))) {
      setRaw(text(value, per)); setOwnError(""); setError(id, "");
    }
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => setError(id, ""), [id, setError]);
  const change = (e) => {
    const next = read(e.target.value);
    setRaw(e.target.value);
    setOwnError(next.error || "");
    setError(id, next.error || "");
    if (!next.error) onChange(next.value);
  };
  return (
    <div className={`field ${error ? "wrong" : ""} ${changed ? "changed" : ""}`}>
      <label htmlFor={id}>{name}</label>
      <div className="ctl">
        <input id={id} type="text" inputMode={limits[0] < 0 || dollars ? "text" : "decimal"} autoComplete="off" value={raw}
               placeholder={empty} onChange={change} aria-invalid={!!error} aria-describedby={`${id}-note`} />
        <span className="unit">{unit}</span>
      </div>
      <p id={`${id}-note`} className={error ? "err" : "muted hint"}>{error || hint || ""}</p>
    </div>
  );
}

function Side({ legend, value, onChange }) {
  return (
    <fieldset className="field"><legend>{legend}</legend>
      <div className="seg">
        <button type="button" aria-pressed={value} onClick={() => onChange(true)}>Pay fixed</button>
        <button type="button" aria-pressed={!value} onClick={() => onChange(false)}>Receive fixed</button>
      </div></fieldset>
  );
}
const Check = ({ checked, onChange, children }) => (
  <label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{children}</label>
);

function Csa({ prefix, value, onChange, setError }) {
  return (
    <>
      <NumberField id={`${prefix}-threshold`} name="Threshold" unit="$ thousand" per={1e3} dollars value={value.threshold} limits={LIMITS.threshold}
                   hint="Exposure allowed before collateral is called." setError={setError} onChange={(v) => onChange({ threshold: v })} />
      <NumberField id={`${prefix}-mta`} name="Minimum transfer" unit="$ thousand" per={1e3} dollars value={value.mta} limits={LIMITS.mta}
                   setError={setError} onChange={(v) => onChange({ mta: v })} />
      <NumberField id={`${prefix}-mpor`} name="Margin period" unit="business days" whole value={value.mpor_days} limits={LIMITS.mpor_days}
                   hint="Time to close out after a missed call." setError={setError} onChange={(v) => onChange({ mpor_days: v })} />
    </>
  );
}

function Book({ s, set, setError }) {
  const trade = (i, patch) => set({ trades: s.trades.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const netSet = (i, patch) => set({ sets: s.sets.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const removeSet = (i) => {
    const rest = s.sets.filter((_, j) => j !== i);
    set({ sets: rest, trades: s.trades.map((t) => (t.netting_set === s.sets[i].id ? { ...t, netting_set: rest[0].id } : t)) });
  };
  return (
    <>
      <h3>Trades</h3>
      {s.trades.map((t, i) => (
        <details className="fold" key={t.id}>
          <summary><span><strong>{t.id}</strong> {t.pay_fixed ? "Pay" : "Receive"} fixed, {mm(t.notional)}<br />
            <span className="muted">Years {t.start} to {t.end}, in {t.netting_set}</span></span></summary>
          <Side legend="You pay or receive the fixed rate" value={t.pay_fixed} onChange={(v) => trade(i, { pay_fixed: v })} />
          <NumberField id={`${t.id}-notional`} name="Notional" unit="$ million" per={1e6} dollars value={t.notional} limits={LIMITS.notional}
                       setError={setError} onChange={(v) => trade(i, { notional: v })} />
          <NumberField id={`${t.id}-start`} name="Starts in" unit="years" whole value={t.start} limits={[0, 9]} setError={setError}
                       onChange={(v) => trade(i, { start: v, end: Math.max(t.end, v + 1) })} />
          <NumberField id={`${t.id}-end`} name="Ends in" unit="years" whole value={t.end} limits={[1, 10]} setError={setError}
                       onChange={(v) => trade(i, { end: v, start: Math.min(t.start, v - 1) })} />
          <NumberField id={`${t.id}-rate`} name="Fixed rate" unit="%" per={0.01} empty="Fair rate" value={t.fixed_rate} limits={LIMITS.fixed_rate}
                       hint="Leave empty for the fair rate (par)." setError={setError} onChange={(v) => trade(i, { fixed_rate: v })} />
          <div className="field"><label htmlFor={`${t.id}-set`}>Netting set</label>
            <select id={`${t.id}-set`} value={t.netting_set} onChange={(e) => trade(i, { netting_set: e.target.value })}>
              {s.sets.map((x) => <option key={x.id}>{x.id}</option>)}</select></div>
          {s.trades.length > 1 && <button type="button" className="link" onClick={() => set({ trades: s.trades.filter((_, j) => j !== i) })}>Remove {t.id}</button>}
        </details>
      ))}
      <button type="button" className="btn wide" disabled={s.trades.length >= MAX_TRADES}
              onClick={() => set({ trades: [...s.trades, { id: nextId("T", s.trades), netting_set: s.sets[0].id, pay_fixed: true, notional: 10e6, start: 0, end: 5, fixed_rate: null }] })}>
        Add a trade</button>
      <h3>Netting sets</h3>
      <p className="muted">Trades offset each other inside a set, never across sets.</p>
      {s.sets.map((x, i) => {
        const n = s.trades.filter((t) => t.netting_set === x.id).length;
        return (
          <details className="fold" key={x.id}>
            <summary><span><strong>{x.id}</strong> {n} {n === 1 ? "trade" : "trades"}<br /><span className="muted">{x.collateralised ? "With collateral" : "No collateral"}</span></span></summary>
            <div className="field"><Check checked={x.collateralised} onChange={(v) => netSet(i, { collateralised: v })}>Collateral agreement (CSA)</Check></div>
            {x.collateralised && <Csa prefix={x.id} value={x} setError={setError} onChange={(p) => netSet(i, p)} />}
            {s.sets.length > 1 && <button type="button" className="link" onClick={() => removeSet(i)}>
              Remove {x.id}{n > 0 && `, moving its ${n === 1 ? "trade" : "trades"} to ${s.sets.find((_, j) => j !== i).id}`}</button>}
          </details>
        );
      })}
      <button type="button" className="btn wide" disabled={s.sets.length >= MAX_SETS}
              onClick={() => set({ sets: [...s.sets, { id: nextId("NS", s.sets), collateralised: false, threshold: 100000, mta: 25000, mpor_days: 10 }] })}>
        Add a netting set</button>
    </>
  );
}

/** Every input, in one column. `ran` holds the inputs of the last run, to mark what changed. */
export default function InputsPanel({ s, set, ran, fairRate, setError, onExample, device, setDevice, footer }) {
  const p = s.params;
  const param = (patch) => set({ params: { ...p, ...patch } });
  const book = modeOf(s.view) === "portfolio";
  const f = (k, name, unit, more) => (
    <NumberField key={k} id={`in-${k}`} name={name} unit={unit} value={p[k]} limits={LIMITS[k]} setError={setError}
                 changed={!!ran && ran.params[k] !== p[k]} onChange={(v) => param({ [k]: v })} {...more} />
  );
  return (
    <>
      <div className="field"><label htmlFor="example">Start from an example</label>
        <select id="example" value="" onChange={(e) => onExample(EXAMPLES[e.target.value].state)}>
          <option value="" disabled>Choose one</option>
          {EXAMPLES.map((x, i) => <option key={x.name} value={i}>{x.name}</option>)}
        </select></div>
      <fieldset className="field"><legend>Try a stress</legend>
        <div className="presets">
          <button type="button" className="btn" onClick={() => param({ vol_change: 0.5, rate_shift: 0 })}>Volatility +50%</button>
          <button type="button" className="btn" onClick={() => param({ vol_change: 0, rate_shift: 0.005 })}>Rates +50bp</button>
        </div></fieldset>
      {book ? <Book s={s} set={set} setError={setError} /> : (
        <>
          <Side legend="You pay or receive the fixed rate" value={p.pay_fixed} onChange={(v) => param({ pay_fixed: v })} />
          {f("notional", "Notional", "$ million", { per: 1e6, dollars: true })}
          {f("maturity", "Length", "years", { whole: true })}
          {f("fixed_rate", "Fixed rate", "%", { per: 0.01, empty: fairRate === null ? "Fair rate" : `Fair, ${(fairRate * 100).toFixed(2)}`,
            hint: "Leave empty for the fair rate (par). It then resets when rates move." })}
        </>
      )}
      {f("vol_change", "Change in volatility", "%", { per: 0.01 })}
      {f("rate_shift", "Shift in rates", "bp", { per: 1e-4 })}
      <details className="fold"><summary>Counterparty</summary>
        {f("cds_spread", "CDS spread", "bp", { per: 1e-4, hint: "Higher means more likely to default." })}
        {f("lgd", "Loss if they default", "%", { per: 0.01 })}
      </details>
      {!book && (
        <details className="fold"><summary>Collateral</summary>
          <p className="muted">Used when the swap is netted with a second one, lower on the page.</p>
          <Csa prefix="in" value={p} setError={setError} onChange={param} />
        </details>
      )}
      <details className="fold"><summary>Rates model</summary>
        <div className="field"><Check checked={s.calibrate} onChange={(v) => set({ calibrate: v })}>Fit to swaption volatilities</Check>
          {s.calibrate && <p className="muted">The starting quotes are examples, not market data.</p>}</div>
        {s.calibrate ? s.quotes.map((q, i) => (
          <NumberField key={i} id={`quote-${i}`} name={`${q.expiry} year option, ${q.tenor} year swap`} unit="bp" value={q.vol_bp} limits={LIMITS.vol_bp}
                       setError={setError} onChange={(v) => set({ quotes: s.quotes.map((x, j) => (j === i ? { ...x, vol_bp: v } : x)) })} />
        )) : <>{f("a", "Mean reversion", "%", { per: 0.01 })}{f("sigma", "Rate volatility", "%", { per: 0.01 })}</>}
      </details>
      <details className="fold"><summary>Simulation</summary>
        {f("n_paths", "Paths", "paths", { whole: true, hint: "More paths are steadier but slower." })}
        {f("seed", "Random seed", "", { whole: true })}
      </details>
      <div className="field"><label htmlFor="th">Appearance</label>
        <select id="th" value={device.theme} onChange={(e) => setDevice({ theme: e.target.value })}>
          <option value="system">Match this device</option><option value="light">Light</option><option value="dark">Dark</option>
        </select></div>
      <div className="field"><Check checked={device.vibrate} onChange={(v) => setDevice({ vibrate: v })}>Vibration</Check>
        <p className="muted">Every vibration also has a visible cue. iPhones show only the cue.</p></div>
      <div className="panel-foot">{footer}</div>
    </>
  );
}
