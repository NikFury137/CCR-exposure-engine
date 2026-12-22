import React, { useState } from "react";
import Chart from "./Chart.jsx";
import { money, pct } from "./format.js";
import { toCsv } from "./state.js";
import { Choice } from "./ui.jsx";

const C = [1, 2, 3, 4, 5].map((n) => `var(--c${n})`);
const line = (name, values, color, dash) => ({ name, values, color, dash });
const profile = (p) => [
  line("Average (EE)", p.ee, C[0]), line("1 in 20 case (PFE 95%)", p.pfe95, C[1]),
  line("1 in 100 case (PFE 99%)", p.pfe99, C[1], "2 3"), line("Running peak (Effective EE)", p.eee, C[0], "6 4"),
];
const savings = (gross, net, csa) => [
  line("No netting", gross.ee, C[3]), line("Netted", net.ee, C[2]), line("Netted, with collateral", csa.ee, C[0]),
];
const ratePct = (v) => pct(v);
const rateAxis = (v) => `${+(v * 100).toFixed(2)}%`;

function viewsFor(r, isBook) {
  if (isBook) {
    return {
      profile: ["Exposure", "What the counterparty could owe you, after netting and collateral.", profile(r.total)],
      savings: ["Netting", "The same trades with each protection added.", savings(r.total_gross, r.total_uncollateralised, r.total)],
      sets: ["By set", "Average exposure of each netting set, after its collateral.",
             Object.entries(r.netting_sets).map(([id, s], i) => line(id, s.profile.ee, C[i]))],
    };
  }
  return {
    profile: ["Exposure", "What the counterparty could owe you on this swap.", profile(r.single)],
    savings: ["Netting", "This swap plus a 3 year receiver swap, with each protection added.", savings(r.gross, r.netted, r.collateralised)],
    stress: ["Stress", "Average exposure if the market moves.",
             [line("Base", r.stress.base.ee, C[0]), line("Rates up 50bp", r.stress.curve_bump.ee, C[2], "6 4"),
              line("Volatility up 50%", r.stress.vol_bump.ee, C[1])]],
    dual: ["Discounting", "Average exposure under each discount curve.",
           [line("Single curve", r.single.ee, C[0]), line("OIS, 15bp lower", r.dual.ee, C[2], "6 4")]],
    rates: ["Rate paths", "25 of the simulated short rates.", null, r.sample_rates, ratePct, rateAxis],
    values: ["Value paths", "25 of the simulated swap values. Below zero, you owe them.", null, r.sample_mtm],
  };
}

function Explorer({ r, isBook }) {
  const [view, setView] = useState("profile");
  const [table, setTable] = useState(false);
  const views = viewsFor(r, isBook);
  const key = views[view] ? view : "profile";
  const [name, about, series, paths, format, axis] = views[key];
  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(r.times, series)], { type: "text/csv" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `ccr-${key}.csv` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const every = 13; // half years
  return (
    <section className="block" aria-label="Charts">
      <h2>Over the life of the {isBook ? "book" : "swap"}</h2>
      <Choice label="Chart" scroll value={key} onChange={setView}
              options={Object.entries(views).map(([k, v]) => [k, v[0]])} />
      <p className="help">{about}</p>
      <Chart key={key} label={name} times={r.times} series={series} paths={paths} format={format} axis={axis} />
      {series && (
        <div className="actions">
          <button type="button" className="quiet" aria-expanded={table} onClick={() => setTable(!table)}>{table ? "Hide table" : "Show as table"}</button>
          <button type="button" className="quiet" onClick={download}>Download CSV</button>
        </div>
      )}
      {series && table && (
        <div className="scroll" tabIndex={0} role="region" aria-label={`${name} table`}>
          <table><thead><tr><th>Year</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
            <tbody>{r.times.map((t, i) => (i % every ? null : (
              <tr key={t}><td>{t.toFixed(1)}</td>{series.map((s) => <td key={s.name}>{money(s.values[i])}</td>)}</tr>
            )))}</tbody></table>
        </div>
      )}
    </section>
  );
}

function Ledger({ r, main, isBook }) {
  const rows = [
    ["Average exposure, year 1", "EPE", money(main.epe), "The average amount the counterparty would owe you over the first year."],
    ["Regulatory average", "Effective EPE", money(main.eff_epe), "Like EPE, but once exposure rises it is not allowed to fall. Banks use it for capital."],
    ["Highest average", "Peak EE", `${money(main.peak_ee)}, year ${main.peak_ee_time.toFixed(1)}`, "The date when the average amount owed to you is largest."],
    ["Bad case, 1 in 20", "Peak PFE 95%", money(main.peak_pfe95), "On its worst date, exposure stays below this in 95% of simulated paths. Credit limits are often set on it."],
    ["Very bad case, 1 in 100", "Peak PFE 99%", money(main.peak_pfe99), "On its worst date, exposure stays below this in 99% of simulated paths."],
    ["Price of default risk", "CVA", money(r.cva), "The expected loss from default, in today's money. Assumes default is unrelated to rates."],
    ...(isBook ? [] : [["Fair fixed rate", "Par rate", pct(r.par_rate), "The fixed rate that makes the swap worth zero today."]]),
  ];
  return (
    <section className="block">
      <h2>The numbers</h2>
      <p className="help">Open a line to see what it means.</p>
      {rows.map(([plain, term, value, why]) => (
        <details className="line" key={term}>
          <summary><span>{plain} <small>{term}</small></span><b>{value}</b></summary>
          <p>{why}</p>
        </details>
      ))}
    </section>
  );
}

function Ladder({ gross, net, csa, isBook }) {
  const steps = [["No protection", gross.ead, "var(--c4)"], ["With netting", net.ead, "var(--c3)"], ["With netting and collateral", csa.ead, "var(--c1)"]];
  const max = Math.max(...steps.map((s) => s[1]), 1);
  const saved = gross.ead > 0 ? 1 - csa.ead / gross.ead : 0;
  return (
    <section className="block">
      <h2>{saved > 0.005 ? `Netting and collateral remove ${Math.round(saved * 100)}%` : "Netting and collateral change little here"}</h2>
      <p className="help">EAD {isBook ? "for this book" : "for this swap plus a 3 year receiver swap"}.</p>
      {steps.map(([n, v, color]) => (
        <div className="bar" key={n}><span>{n}</span><b>{money(v)}</b>
          <i aria-hidden="true" style={{ width: `${Math.max((v / max) * 100, 0.5)}%`, background: color }} /></div>
      ))}
    </section>
  );
}

function Drivers({ trades }) {
  const max = Math.max(...trades.map((t) => Math.abs(t.epe_contribution)), 1);
  const sorted = [...trades].sort((a, b) => b.epe_contribution - a.epe_contribution);
  return (
    <section className="block">
      <h2>What drives it</h2>
      <p className="help">Each trade's share of year 1 exposure, before collateral. Trades to the left of the line reduce it.</p>
      {sorted.map((t) => (
        <div className="bar split" key={t.id}>
          <span><strong>{t.id}</strong> {t.pay_fixed ? "Pay" : "Receive"} {pct(t.fixed_rate)}, {t.netting_set}</span><b>{money(t.epe_contribution)}</b>
          <div aria-hidden="true"><i className={t.epe_contribution < 0 ? "neg" : ""} style={{ width: `${(Math.abs(t.epe_contribution) / max) * 50}%` }} /></div>
        </div>
      ))}
    </section>
  );
}

function StressTable({ stress }) {
  const rows = [["Base", stress.base], ["Rates up 50bp", stress.curve_bump], ["Volatility up 50%", stress.vol_bump]];
  return (
    <section className="block">
      <h2>If the market moves</h2>
      <table><thead><tr><th>Scenario</th><th>EAD</th><th>Peak EE</th><th>CVA</th></tr></thead>
        <tbody>{rows.map(([n, v]) => <tr key={n}><td>{n}</td><td>{money(v.ead)}</td><td>{money(v.peak_ee)}</td><td>{money(v.cva)}</td></tr>)}</tbody></table>
    </section>
  );
}

function Fit({ cal }) {
  return (
    <section className="block">
      <h2>Model fit</h2>
      <p className="help">Mean reversion {pct(cal.a)}, volatility {pct(cal.sigma, 3)}. Typical miss {cal.rmse_bp.toFixed(1)}bp (RMSE).</p>
      <table><thead><tr><th>Swaption</th><th>Quote</th><th>Model</th><th>Miss</th></tr></thead>
        <tbody>{cal.quotes.map((q) => (
          <tr key={`${q.expiry}x${q.tenor}`}><td>{q.expiry}y into {q.tenor}y</td><td>{q.market_bp.toFixed(1)}</td><td>{q.model_bp.toFixed(1)}</td>
            <td>{q.error_bp > 0 ? "+" : ""}{q.error_bp.toFixed(1)}</td></tr>
        ))}</tbody></table>
    </section>
  );
}

export default function Results({ r, previous }) {
  const isBook = !!r.trades;
  const main = isBook ? r.total : r.single;
  const change = previous == null ? 0 : main.ead - previous;
  return (
    <>
      <section className="answer">
        <h1>For capital, this {isBook ? "book" : "swap"} counts as a loan of <strong>{money(main.ead)}</strong></h1>
        <p>That is the exposure at default (EAD), the usual starting point for capital.
          {" "}On average you are owed at most {money(main.peak_ee)}, around year {main.peak_ee_time.toFixed(1)}.
          {" "}In a 1 in 20 case it could reach {money(main.peak_pfe95)}.</p>
        {Math.abs(change) >= 50 && (
          <p className="change">{change > 0 ? "Up" : "Down"} {money(Math.abs(change))} from your last run</p>
        )}
      </section>
      <Explorer r={r} isBook={isBook} />
      <div className="pair">
        <Ledger r={r} main={main} isBook={isBook} />
        <div>
          <Ladder isBook={isBook} gross={isBook ? r.total_gross : r.gross} net={isBook ? r.total_uncollateralised : r.netted}
                  csa={isBook ? r.total : r.collateralised} />
          {isBook ? <Drivers trades={r.trades} /> : <StressTable stress={r.stress} />}
          {r.calibration && <Fit cal={r.calibration} />}
        </div>
      </div>
    </>
  );
}
