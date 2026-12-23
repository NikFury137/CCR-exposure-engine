import React from "react";
import LedgerProfile, { BackToBack, Paths } from "./Ledger.jsx";
import { NumberField } from "./InputsPanel.jsx";
import { delta, mm, money, pct, signed } from "./format.js";
import { limitCheck, profilePoints } from "./profile.js";
import { LIMIT_RANGE, toCsv } from "./state.js";
import { saveFile } from "./platform.js";

const Term = ({ children }) => <span className="term">({children})</span>;
const tone = (v) => (v >= 50 ? "bad" : "");

/** Label, technical term, right-aligned figure. */
function RuledTable({ rows, first = "68%" }) {
  return (
    <table><tbody>{rows.map(([plain, term, value, cls = "", total], i) => (
      <tr key={plain} className={total ? "total" : ""}>
        <th scope="row" style={i ? undefined : { width: first }}>{plain} {term && <Term>{term}</Term>}</th><td className={cls}>{value}</td></tr>
    ))}</tbody></table>
  );
}

function Savings({ steps }) {
  const max = Math.max(...steps.map((s) => s.value), 1);
  return (
    <div className="bars">{steps.map(({ name, value, note }, i) => {
      const before = i ? steps[i - 1].value : value;
      const saved = before - value;
      return (
        <div className="barrow" key={name}>
          <div className="t"><span>{name}</span><strong>{money(value)}</strong></div>
          <div className="track" aria-hidden="true">
            <i className="solid" style={{ left: 0, width: `${(value / max) * 100}%` }} />
            {saved > 0 && <i className="saved" style={{ left: `${(value / max) * 100}%`, width: `${(saved / max) * 100}%` }} />}
          </div>
          {i > 0 && <p>{saved >= 50 ? `${note} ${money(saved)}.` : `${note} nothing here.`}</p>}
        </div>
      );
    })}</div>
  );
}
const savingSteps = (gross, net, csa) => [
  { name: "No protection", value: gross.ead }, { name: "After netting", value: net.ead, note: "Netting trades against each other saves" },
  { name: "After netting and collateral", value: csa.ead, note: "Collateral saves a further" }];

const csv = (name, times, p) => saveFile(name, toCsv(times, [["EE", p.ee], ["PFE 95%", p.pfe95], ["PFE 99%", p.pfe99], ["Effective EE", p.eee]]
  .map(([n, values]) => ({ name: n, values }))));
const Download = ({ onClick }) => <button type="button" className="link" onClick={onClick}>Download every date (CSV)</button>;

const alpha = (p) => (p.eff_epe > 0 ? +(p.ead / p.eff_epe).toFixed(3) : 1.4);
const keyNumbers = (p, cva) => [
  ["Average exposure over the first year", "EPE", money(p.epe)],
  [`Highest average, at year ${p.peak_ee_time.toFixed(1)}`, "peak EE", money(p.peak_ee)],
  ["Highest bad case, 1 in 20", "peak PFE 95%", money(p.peak_pfe95)],
  ["Highest extreme, 1 in 100", "peak PFE 99%", money(p.peak_pfe99)],
  ["Price of the default risk", "CVA", money(cva)],
];
function Reached({ p }) {
  return (
    <section className="pad block"><h2>How the figure is reached</h2>
      <RuledTable rows={[["First-year average, never stepping back down", "Effective EPE", money(p.eff_epe)],
        ["Regulatory multiplier", "alpha", `× ${alpha(p)}`], ["Exposure at default", "EAD", money(p.ead), "", true]]} /></section>
  );
}
function Fit({ cal }) {
  return (
    <section className="pad block"><h2>How well the model fits</h2>
      <p className="lead-in">Mean reversion {pct(cal.a)}, rate volatility {pct(cal.sigma, 3)}. Typical miss {cal.rmse_bp.toFixed(1)}bp (RMSE).</p>
      <table><thead><tr><th scope="col" style={{ width: "40%" }}>Option, swap</th><th scope="col" className="n">Quote</th><th scope="col" className="n">Model</th><th scope="col" className="n">Miss</th></tr></thead>
        <tbody>{cal.quotes.map((q, i) => (
          <tr key={i}><th scope="row">{q.expiry} year, {q.tenor} year</th><td>{q.market_bp.toFixed(1)}</td><td>{q.model_bp.toFixed(1)}</td><td>{signed(+q.error_bp.toFixed(1), "")}</td></tr>
        ))}</tbody></table></section>
  );
}
const coupons = (payFixed) => (payFixed
  ? "Time runs down the page, and every rule is a coupon date. At half years they pay you, so exposure steps down. At whole years your fixed payment is behind you, so it steps up."
  : "Time runs down the page, and every rule is a coupon date. At half years your payment is behind you, so exposure steps up. At whole years they pay you the fixed coupon, so it steps down.");

export function SwapView({ r, inputs, stale, moved, feedback }) {
  const s = r.single;
  const reset = inputs.params.fixed_rate === null;
  const moves = [["Volatility up 50%", r.stress.vol_bump.ead], ["Rates up 50bp", r.stress.curve_bump.ead]]
    .map(([name, ead]) => ({ name, ead, change: ead - s.ead })).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  return (
    <div className="cols">
      <section className="a-area pad">
        <h1>If they default, they could owe you</h1>
        <p className={`big ${feedback.cue("done")}`}>{money(s.ead)}</p>
        <p className="sub">Exposure at default (EAD), before recovery{stale}</p>
        {moved && <p className="moved"><strong>What moved.</strong> {moved}</p>}
        <table className="lead-table">
          <thead><tr><th scope="col" style={{ width: "46%" }}>What moves it</th><th scope="col" className="n">Change</th><th scope="col" className="n">New EAD</th></tr></thead>
          <tbody>{moves.map((m, i) => (
            <tr key={m.name}><th scope="row">{i === 0 ? <strong>{m.name}</strong> : m.name}
              {m.name.startsWith("Rates") && <span className="term"> ({reset ? "fixed rate reset to fair" : "fixed rate held"})</span>}</th>
              <td className={tone(m.change)}>{delta(m.change)}</td><td>{money(m.ead)}</td></tr>
          ))}</tbody></table>
      </section>
      <div className="k-area">
        <Reached p={s} />
        <section className="pad block"><h2>Key numbers</h2><RuledTable rows={keyNumbers(s, r.cva)} /></section>
        {r.calibration && <Fit cal={r.calibration} />}
      </div>
      <LedgerProfile title="Exposure, coupon by coupon" times={r.times} profile={s} perYear={r.coupons_per_year} feedback={feedback}
                     actions={<Download onClick={() => csv("ccr-swap.csv", r.times, s)} />}>{coupons(inputs.params.pay_fixed)}</LedgerProfile>
      <section className="wide-area pad block pairs">
        <div><h2>Netted with a second swap</h2>
          <p className="lead-in">Adds a $10mm, 3 year swap where you receive fixed. Figures are EAD.</p>
          <Savings steps={savingSteps(r.gross, r.netted, r.collateralised)} />
          <h2 className="next">Discounted another way</h2>
          <RuledTable rows={[["One curve for everything", "", money(s.ead)], ["Discounting on OIS, 15bp lower", "", money(r.dual.ead)]]} /></div>
        <div><h2>A sample of what was simulated</h2>
          <p className="lead-in">{r.sample_mtm.length} of {inputs.params.n_paths.toLocaleString("en-US")} paths. Time runs down.</p>
          <div className="path-pair">
            <Paths title="Short rate" times={r.times} paths={r.sample_rates} format={(v) => pct(v, 1)} />
            <Paths title="Swap value to you" times={r.times} paths={r.sample_mtm} format={money} />
          </div></div>
      </section>
    </div>
  );
}

export function LimitView({ r, limit, setLimit, setError, feedback }) {
  const s = r.single;
  const has = limit !== null;
  const c = limitCheck(profilePoints(r.times, s, r.coupons_per_year), has ? limit : Infinity);
  const top = Math.max(Math.ceil((s.peak_pfe99 * 1.2) / 1e4) * 1e4, 5e4);
  const step = Math.max(1e3, 10 ** Math.floor(Math.log10(top / 100)));
  const slide = (e) => {
    const v = Math.max(+e.target.value, LIMIT_RANGE[0]);
    if (has && (s.peak_pfe95 > v) !== c.over) feedback.fire("cross");
    setLimit(v);
  };
  return (
    <div className="cols">
      <section className="a-area pad">
        <h1>{!has ? "At its highest, the bad case reaches" : c.over ? "At its highest, the bad case passes your limit by" : "At its highest, the bad case stays under your limit by"}</h1>
        <p className={`big ${has && c.over ? "bad" : ""}`}>{money(has ? Math.abs(c.gap) : c.peak)}</p>
        <p className="sub">{has ? `1 in 20 case (PFE 95%) peaks at ${money(c.peak)}, limit ${money(limit)}` : "1 in 20 case (PFE 95%). Set a limit to see when it is passed."}</p>
        <div className="limit-field">
          <NumberField id="limit" name="Your credit limit" unit="$ thousand" per={1e3} dollars empty="None set" value={limit} limits={LIMIT_RANGE} setError={setError} onChange={setLimit} />
          <input type="range" min="0" max={top} step={step} value={has ? Math.min(limit, top) : top} onChange={slide} aria-label="Your credit limit"
                 aria-valuetext={has ? money(limit) : "None set"} />
        </div>
      </section>
      <div className="k-area"><section className="pad block"><h2>Against the limit</h2>
        <RuledTable rows={[["Highest bad case, 1 in 20", "peak PFE 95%", money(c.peak)], ["Your limit", "", has ? money(limit) : "none set"],
          ...(has ? [[c.over ? "Over by" : "Room left", "", money(Math.abs(c.gap)), c.over ? "bad" : "", true],
            ["First date over the limit", "", c.over ? (c.firstYear < 0.05 ? "within weeks" : `year ${c.firstYear.toFixed(1)}`) : "none"], ["Coupon dates over the limit", "", String(c.coupons)]] : []),
          ["Highest extreme, 1 in 100", "peak PFE 99%", money(s.peak_pfe99)]]} /></section></div>
      <LedgerProfile title={has ? "When the bad case passes the limit" : "Exposure, coupon by coupon"} times={r.times} profile={s} perYear={r.coupons_per_year} limit={limit} feedback={feedback}>
        {has ? "Your limit is the heavy upright line. Solid colour to its right is exposure over the limit." : "Set a limit and it appears here as a heavy upright line."}</LedgerProfile>
    </div>
  );
}

export function PortfolioView({ r, stale, moved, feedback }) {
  const { total: t, total_uncollateralised: net, total_gross: gross } = r;
  const trades = [...r.trades].sort((a, b) => b.epe_contribution - a.epe_contribution);
  const lo = Math.min(0, ...trades.map((x) => x.epe_contribution));
  const hi = Math.max(0, ...trades.map((x) => x.epe_contribution));
  const at = (v) => `${((v - lo) / (hi - lo || 1)) * 100}%`;
  const sets = Object.entries(r.netting_sets);
  const sum = sets.reduce((n, [, x]) => n + x.netted.ead, 0);
  return (
    <div className="cols port">
      <section className="a-area pad">
        <h1>If they default, they could owe you, across all trades</h1>
        <p className={`big ${feedback.cue("done")}`}>{money(t.ead)}</p>
        <p className="sub">Exposure at default (EAD), after netting and collateral, before recovery{stale}</p>
        {moved && <p className="moved"><strong>What moved.</strong> {moved}</p>}
        <div className="block"><h2>What netting and collateral save</h2><Savings steps={savingSteps(gross, net, t)} /></div>
        <div className="block"><h2>Key numbers</h2>
          <RuledTable rows={[...keyNumbers(t, r.cva), ["The same without collateral", "CVA", money(r.cva_uncollateralised)]]} /></div>
        {r.calibration && <Fit cal={r.calibration} />}
      </section>
      <section className="l-area pad">
        <h2>What each trade adds</h2>
        <p className="lead-in">Share of the netted average exposure over the first year <Term>EPE</Term>, before collateral. A bar left of zero is a hedge: it lowers the total.</p>
        <div className="bars">
          {trades.map((x) => {
            const v = x.epe_contribution;
            const hedge = v < 0;
            return (
              <div className="barrow" key={x.id}>
                <div className="t"><span>Trade {x.id}{hedge && ", a hedge"}<br /><span className="muted">{x.pay_fixed ? "Pay" : "Receive"} {pct(x.fixed_rate)} on {mm(x.notional)}, years {x.start} to {x.end}, {x.netting_set}</span></span><strong>{money(v)}</strong></div>
                <div className="track" aria-hidden="true">
                  <i className={hedge ? "hedge" : "share"} style={{ left: at(Math.min(v, 0)), width: `${(Math.abs(v) / (hi - lo || 1)) * 100}%` }} />
                  <i className="zero" style={{ left: at(0) }} /></div>
              </div>
            );
          })}
          <div className="barrow final"><div className="t"><strong>Total</strong><strong>{money(net.epe)}</strong></div>
            <p className="muted">The version that never steps back down <Term>Effective EPE</Term> is {money(net.eff_epe)}. Times {alpha(net)}, that gives the netted EAD of {money(net.ead)}.</p></div>
        </div>
        <div className="block"><h2>Exposure by netting set</h2>
          <table><thead><tr><th scope="col" style={{ width: "40%" }}>Netting set</th><th scope="col" className="n">Netted</th><th scope="col" className="n">With collateral</th></tr></thead>
            <tbody>{sets.map(([id, x]) => (
              <tr key={id}><th scope="row">{id}{!x.collateralised && <span className="term"> (no collateral)</span>}</th><td>{money(x.netted.ead)}</td><td>{money(x.profile.ead)}</td></tr>
            ))}<tr className="total"><th scope="row">Portfolio</th><td>{money(net.ead)}</td><td>{money(t.ead)}</td></tr></tbody></table>
          {sum - net.ead > 50 && <p className="muted after">The sets add up to more than the portfolio because they do not all peak at the same time.</p>}</div>
      </section>
      <div className="wide-area"><LedgerProfile title="The whole portfolio, date by date" times={r.times} profile={t} perYear={r.coupons_per_year} feedback={feedback}
        actions={<Download onClick={() => csv("ccr-portfolio.csv", r.times, t)} />}>
        Exposure after netting and collateral. Every rule is half a year, when payments fall.</LedgerProfile></div>
    </div>
  );
}

// name, key, how to show a value, how to show a change (numbers only)
const INPUTS = [
  ["Change in volatility", "vol_change", (v) => signed(v * 100, "%"), (d) => signed(d * 100, " pts")],
  ["Shift in rates", "rate_shift", (v) => signed(v * 1e4, "bp"), (d) => signed(d * 1e4, "bp")],
  ["Side", "pay_fixed", (v) => (v ? "pay" : "receive")],
  ["Notional", "notional", mm, delta],
  ["Length", "maturity", (v) => `${v} yrs`, (d) => signed(d, " yrs")],
  ["CDS spread", "cds_spread", (v) => `${+(v * 1e4).toFixed(2)}bp`, (d) => signed(d * 1e4, "bp")],
  ["Loss if they default", "lgd", (v) => `${+(v * 100).toFixed(2)}%`, (d) => signed(d * 100, " pts")],
];
const inputRows = (a, b) => INPUTS
  .filter(([, k], i) => i < 2 || a.params[k] !== b.params[k])
  .map(([name, k, show, diff]) => {
    const [x, y] = [a.params[k], b.params[k]];
    return { name, a: show(x), b: show(y), change: x === y ? "none" : diff ? diff(y - x) : "changed" };
  });

export function CompareView({ runs, a, b, setA, setB, onRemove }) {
  const A = runs.find((r) => r.id === a) || runs[0];
  const B = runs.find((r) => r.id === b) || runs[1];
  const change = B.figures.ead - A.figures.ead;
  const figures = [["Exposure at default", "EAD", "ead"], ["Average exposure, first year", "EPE", "epe"], ["The same, never stepping back down", "Effective EPE", "eff_epe"],
    ["Highest average", "peak EE", "peak_ee"], ["Highest bad case, 1 in 20", "peak PFE 95%", "peak_pfe95"], ["Highest extreme, 1 in 100", "peak PFE 99%", "peak_pfe99"]]
    .map(([name, term, k]) => [name, term, A.figures[k], B.figures[k]]).concat([["Price of the default risk", "CVA", A.cva, B.cva]]);
  const cells = (name, term, x, y, d, cls) => (
    <tr role="row" key={name}><th role="rowheader" scope="row">{name} <Term>{term}</Term></th><td role="cell">{x}</td><td role="cell">{y}</td><td role="cell" className={cls}>{d}</td></tr>);
  const picker = (id, label, value, onChange) => (
    <div><label htmlFor={id}>{label}</label><select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      {runs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>);
  return (
    <div className="cols comp">
      <section className="a-area pad">
        <h1>{A.id === B.id ? "Choose two different runs to compare them" : `${B.name}, compared with ${A.name[0].toLowerCase() + A.name.slice(1)}, changes what they could owe you by`}</h1>
        <p className={`big ${tone(change)}`}>{Math.abs(change) < 50 ? "$0" : delta(change)}</p>
        <p className="sub">Difference in exposure at default (EAD)</p>
        <div className="picks">{picker("ra", "First run", A.id, setA)}{picker("rb", "Second run", B.id, setB)}</div>
        {[...new Set([A, B])].filter((r) => r.saved).map((r) => <button key={r.id} type="button" className="link" onClick={() => onRemove(r.id)}>Delete saved run: {r.name}</button>)}
        <div className="block"><h2>Differences</h2>
          <table className="compare" role="table"><thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col" style={{ width: "40%" }}>Measure</th>
            {["First", "Second", "Change"].map((h) => <th role="columnheader" scope="col" className="n" key={h}>{h}</th>)}</tr></thead>
            <tbody role="rowgroup">
              {inputRows(A, B).map((r) => cells(r.name, "input", r.a, r.b, r.change, ""))}
              {cells("Fixed rate", "input", pct(A.fixedRate), pct(B.fixedRate), Math.abs(B.fixedRate - A.fixedRate) < 5e-6 ? "none" : signed((B.fixedRate - A.fixedRate) * 1e4, "bp"), "")}
              {figures.map(([name, term, x, y]) => cells(name, term, money(x), money(y), delta(y - x), tone(y - x)))}
            </tbody></table></div>
      </section>
      <section className="l-area pad"><h2>Two profiles, back to back</h2>
        <p className="lead-in">The same years run down the middle. The wider side carries more exposure on that date.</p>
        <BackToBack a={A} b={B} /></section>
    </div>
  );
}
