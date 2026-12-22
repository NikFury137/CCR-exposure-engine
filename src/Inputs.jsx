import React from "react";
import { QuoteEditor } from "./CalibrationCard.jsx";

// key, label, step, scale shown to user (value sent = shown / scale)
const FIELDS = [
  ["Trade", [
    ["maturity", "Maturity (years)", 1, 1],
    ["notional", "Notional ($)", 1000000, 1],
  ]],
  ["Hull-White", [
    ["a", "Mean reversion a (%)", 0.5, 100],
    ["sigma", "Volatility σ (%)", 0.1, 100],
  ]],
  ["Simulation", [
    ["n_paths", "Paths", 500, 1],
    ["seed", "Seed", 1, 1],
  ]],
  ["CSA", [
    ["threshold", "Threshold ($)", 25000, 1],
    ["mta", "Minimum transfer ($)", 5000, 1],
    ["mpor_days", "MPoR (business days)", 1, 1],
  ]],
  ["Credit", [
    ["cds_spread", "CDS spread (bp)", 10, 10000],
    ["lgd", "LGD (%)", 5, 100],
  ]],
];

export const DEFAULTS = {
  maturity: 5, notional: 10000000, pay_fixed: true, a: 0.05, sigma: 0.01,
  n_paths: 5000, seed: 20260531, threshold: 100000, mta: 25000, mpor_days: 10,
  cds_spread: 0.015, lgd: 0.6,
};

const fmt = (v, scale) => +(v * scale).toFixed(6);

export default function Inputs({ params, setParams, onRun, onReset, loading, mode, calibrate, setCalibrate, quotes, setQuotes }) {
  const set = (k, scale) => (e) => {
    const n = parseFloat(e.target.value);
    setParams({ ...params, [k]: Number.isFinite(n) ? n / scale : params[k] });
  };
  return (
    <form className="inputs" onSubmit={(e) => { e.preventDefault(); onRun(); }}>
      {mode === "single" && <fieldset>
        <legend>Direction</legend>
        <label className="row">
          <select value={params.pay_fixed ? "pay" : "rec"}
                  onChange={(e) => setParams({ ...params, pay_fixed: e.target.value === "pay" })}>
            <option value="pay">Pay fixed (payer swap)</option>
            <option value="rec">Receive fixed (receiver swap)</option>
          </select>
        </label>
      </fieldset>}
      {FIELDS.filter(([g]) => mode === "single" || !["Trade", "CSA"].includes(g)).map(([group, fields]) => (
        <fieldset key={group}>
          <legend>{group}</legend>
          {group === "Hull-White" && (
            <label className="row check">
              <input type="checkbox" checked={calibrate} onChange={(e) => setCalibrate(e.target.checked)} />
              <span>Calibrate to swaption vols</span>
            </label>
          )}
          {fields.map(([k, label, step, scale]) => (
            <label key={k} className="row">
              <span>{label}</span>
              <input type="number" step={step} value={fmt(params[k], scale)} onChange={set(k, scale)}
                     disabled={calibrate && (k === "a" || k === "sigma")} />
            </label>
          ))}
          {group === "Hull-White" && calibrate && <QuoteEditor quotes={quotes} setQuotes={setQuotes} />}
        </fieldset>
      ))}
      <div className="buttons">
        <button type="submit" disabled={loading}>{loading ? "Running…" : "Run"}</button>
        <button type="button" className="secondary" onClick={onReset} disabled={loading}>Reset</button>
      </div>
      <p className="note">Inputs outside the engine's limits are clamped on the server.</p>
    </form>
  );
}
