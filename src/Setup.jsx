import React, { useState } from "react";
import { EXAMPLES, LIMITS, MAX_SETS, MAX_TRADES, nextId } from "./state.js";
import { compact } from "./format.js";
import { Choice, NumberField, Switch } from "./ui.jsx";

const DIRECTION = [[true, "Pay fixed"], [false, "Receive fixed"]];

function CsaFields({ value, onChange }) {
  return (
    <>
      <NumberField label="Threshold" unit="$" value={value.threshold} limits={LIMITS.threshold}
                   onChange={(v) => onChange({ threshold: v })} hint="Exposure allowed before collateral is called" />
      <NumberField label="Minimum transfer" unit="$" value={value.mta} limits={LIMITS.mta}
                   onChange={(v) => onChange({ mta: v })} />
      <NumberField label="Margin period" unit="business days" whole value={value.mpor_days} limits={LIMITS.mpor_days}
                   onChange={(v) => onChange({ mpor_days: v })} hint="Time to close out after a missed call" />
    </>
  );
}

function Trades({ s, set }) {
  const [open, setOpen] = useState(null);
  const up = (i, patch) => set({ trades: s.trades.map((t, j) => (j === i ? { ...t, ...patch } : t)) });
  const add = () => {
    set({ trades: [...s.trades, { id: nextId("T", s.trades), netting_set: s.sets[0].id, pay_fixed: true,
                                  notional: 10e6, start: 0, end: 5, fixed_rate: null }] });
    setOpen(s.trades.length);
  };
  return (
    <section>
      <h3>Trades <span className="count">{s.trades.length} of {MAX_TRADES}</span></h3>
      {s.trades.map((t, i) => (
        <div className="item" key={t.id}>
          <button type="button" className="item-head" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
            <b>{t.id}</b>
            <span>{t.pay_fixed ? "Pay" : "Receive"} fixed, {compact(t.notional)}<br />
              <small>Year {t.start} to {t.end}, in {t.netting_set}</small></span>
            <i aria-hidden="true">{open === i ? "Close" : "Edit"}</i>
          </button>
          {open === i && (
            <div className="item-body">
              <Choice label="Direction" options={DIRECTION} value={t.pay_fixed} onChange={(v) => up(i, { pay_fixed: v })} />
              <NumberField label="Notional" unit="$" value={t.notional} limits={LIMITS.notional} onChange={(v) => up(i, { notional: v })} />
              <NumberField label="Starts in" unit="years" whole value={t.start} limits={[0, 9]}
                           onChange={(v) => up(i, { start: v, end: Math.max(t.end, v + 1) })} />
              <NumberField label="Ends in" unit="years" whole value={t.end} limits={[1, 10]}
                           onChange={(v) => up(i, { end: v, start: Math.min(t.start, v - 1) })} />
              <NumberField label="Fixed rate" unit="%" scale={100} optional value={t.fixed_rate} limits={LIMITS.fixed_rate}
                           onChange={(v) => up(i, { fixed_rate: v })} hint="Leave empty for the fair (par) rate" />
              <div className="field">
                <label htmlFor={`ns-${t.id}`}>Netting set</label>
                <select id={`ns-${t.id}`} value={t.netting_set} onChange={(e) => up(i, { netting_set: e.target.value })}>
                  {s.sets.map((x) => <option key={x.id}>{x.id}</option>)}
                </select>
              </div>
              {s.trades.length > 1 && (
                <button type="button" className="quiet danger" onClick={() => {
                  setOpen(null); set({ trades: s.trades.filter((_, j) => j !== i) });
                }}>Remove {t.id}</button>
              )}
            </div>
          )}
        </div>
      ))}
      <button type="button" className="quiet" onClick={add} disabled={s.trades.length >= MAX_TRADES}>Add a trade</button>
    </section>
  );
}

function NettingSets({ s, set }) {
  const up = (i, patch) => set({ sets: s.sets.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const remove = (i) => {
    const rest = s.sets.filter((_, j) => j !== i);
    set({ sets: rest, trades: s.trades.map((t) => (t.netting_set === s.sets[i].id ? { ...t, netting_set: rest[0].id } : t)) });
  };
  return (
    <section>
      <h3>Netting sets <span className="count">{s.sets.length} of {MAX_SETS}</span></h3>
      <p className="help">Trades offset each other inside a set, never across sets.</p>
      {s.sets.map((x, i) => {
        const n = s.trades.filter((t) => t.netting_set === x.id).length;
        return (
          <div className="item" key={x.id}>
            <Switch label={<><b>{x.id}</b> has a collateral agreement <small>{n} {n === 1 ? "trade" : "trades"}</small></>}
                    checked={x.collateralised} onChange={(v) => up(i, { collateralised: v })} />
            {x.collateralised && <div className="item-body"><CsaFields value={x} onChange={(p) => up(i, p)} /></div>}
            {s.sets.length > 1 && (
              <button type="button" className="quiet danger" onClick={() => remove(i)}>
                Remove {x.id}{n > 0 && ` and move its ${n === 1 ? "trade" : "trades"} to ${s.sets.find((_, j) => j !== i).id}`}
              </button>
            )}
          </div>
        );
      })}
      <button type="button" className="quiet" disabled={s.sets.length >= MAX_SETS}
              onClick={() => set({ sets: [...s.sets, { id: nextId("NS", s.sets), collateralised: false,
                                                       threshold: 100000, mta: 25000, mpor_days: 10 }] })}>Add a netting set</button>
    </section>
  );
}

export default function Setup({ s, set, onExample, loading }) {
  const p = s.params;
  const param = (patch) => set({ params: { ...p, ...patch } });
  return (
    <div className="setup">
      <div className="field stacked">
        <label htmlFor="example">Start from an example</label>
        <select id="example" value="" disabled={loading} onChange={(e) => onExample(EXAMPLES[e.target.value].state)}>
          <option value="" disabled>Choose one</option>
          {EXAMPLES.map((x, i) => <option key={x.name} value={i}>{x.name}</option>)}
        </select>
      </div>

      {s.mode === "single" ? (
        <section>
          <h3>Swap</h3>
          <Choice label="Direction" options={DIRECTION} value={p.pay_fixed} onChange={(v) => param({ pay_fixed: v })} />
          <NumberField label="Notional" unit="$" value={p.notional} limits={LIMITS.notional} onChange={(v) => param({ notional: v })} />
          <NumberField label="Maturity" unit="years" whole value={p.maturity} limits={LIMITS.maturity} onChange={(v) => param({ maturity: v })} />
        </section>
      ) : (<><Trades s={s} set={set} /><NettingSets s={s} set={set} /></>)}

      <section>
        <h3>Counterparty</h3>
        <NumberField label="CDS spread" unit="bp" scale={10000} value={p.cds_spread} limits={LIMITS.cds_spread}
                     onChange={(v) => param({ cds_spread: v })} hint="Higher means more likely to default" />
        <NumberField label="Loss if they default" unit="%" scale={100} value={p.lgd} limits={LIMITS.lgd} onChange={(v) => param({ lgd: v })} />
      </section>

      {s.mode === "single" && (
        <details>
          <summary>Collateral agreement</summary>
          <p className="help">Used in the netting example, which adds a 3 year receiver swap.</p>
          <CsaFields value={p} onChange={param} />
        </details>
      )}
      <details>
        <summary>Rates model</summary>
        <Switch label="Fit to swaption vols" checked={s.calibrate} onChange={(v) => set({ calibrate: v })} />
        {s.calibrate ? (
          <>
            <p className="help">Normal vols in bp. The starting values are illustrative, not market data.</p>
            {s.quotes.map((q, i) => (
              <NumberField key={`${q.expiry}x${q.tenor}`} label={`${q.expiry}y into ${q.tenor}y`} unit="bp"
                           value={q.vol_bp} limits={LIMITS.vol_bp}
                           onChange={(v) => set({ quotes: s.quotes.map((x, j) => (j === i ? { ...x, vol_bp: v } : x)) })} />
            ))}
          </>
        ) : (
          <>
            <NumberField label="Mean reversion" unit="%" scale={100} value={p.a} limits={LIMITS.a} onChange={(v) => param({ a: v })} />
            <NumberField label="Volatility" unit="%" scale={100} value={p.sigma} limits={LIMITS.sigma} onChange={(v) => param({ sigma: v })} />
          </>
        )}
      </details>
      <details>
        <summary>Simulation</summary>
        <NumberField label="Paths" whole value={p.n_paths} limits={LIMITS.n_paths} onChange={(v) => param({ n_paths: v })}
                     hint="More paths are steadier but slower" />
        <NumberField label="Seed" whole plain value={p.seed} limits={LIMITS.seed} onChange={(v) => param({ seed: v })} />
      </details>
    </div>
  );
}
