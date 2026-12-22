import React from "react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  BarChart, Bar, ReferenceLine,
} from "recharts";
import { axisMoney, money, rows } from "./format.js";

const COLORS = ["#1f4e79", "#c0504d", "#2e7d32", "#b8860b", "#7f7f7f", "#6a3d9a"];

export default function PortfolioResults({ r }) {
  const t = r.times;
  const tot = r.total;
  const setIds = Object.keys(r.netting_sets);
  const cards = [
    ["EPE (1Y)", money(tot.epe)],
    ["Effective EPE", money(tot.eff_epe)],
    ["EAD", money(tot.ead)],
    ["Peak EE", `${money(tot.peak_ee)} at ${tot.peak_ee_time.toFixed(1)}y`],
    ["Peak PFE 95% / 99%", `${money(tot.peak_pfe95)} / ${money(tot.peak_pfe99)}`],
    ["CVA", money(r.cva)],
  ];
  const lines = [["tot", "Total (after CSAs)"], ["unc", "Netted, no CSA", { dash: "6 3" }],
                 ["gross", "No netting, no CSA", { dash: "2 2" }]];
  const bars = r.trades.map((x) => ({ name: x.id, v: x.epe_contribution }));
  return (
    <>
      <section className="metrics">
        {cards.map(([k, v]) => (
          <div key={k} className="metric"><div className="k">{k}</div><div className="v">{v}</div></div>
        ))}
      </section>
      <section className="card">
        <h3>What netting and collateral save (EAD)</h3>
        <table>
          <tbody>
            <tr><td>No netting, no CSA</td><td>{money(r.total_gross.ead)}</td><td>EPE {money(r.total_gross.epe)}</td></tr>
            <tr><td>Netted within each set</td><td>{money(r.total_uncollateralised.ead)}</td><td>EPE {money(r.total_uncollateralised.epe)}</td></tr>
            <tr><td>Netted and collateralised</td><td>{money(tot.ead)}</td><td>EPE {money(tot.epe)}</td></tr>
            <tr><td>CVA, no CSA / with CSA</td><td>{money(r.cva_uncollateralised)}</td><td>{money(r.cva)}</td></tr>
          </tbody>
        </table>
      </section>
      <section className="card">
        <h3>Total exposure profile</h3>
        <ResponsiveContainer width="100%" height={300}>
          <LineChart data={rows(t, { tot: tot.ee, unc: r.total_uncollateralised.ee, gross: r.total_gross.ee,
                                     p95: tot.pfe95 })}
                     margin={{ top: 5, right: 20, bottom: 20, left: 10 }}>
            <CartesianGrid stroke="#eee" />
            <XAxis dataKey="t" type="number" domain={[0, "dataMax"]} tickFormatter={(x) => `${x}y`} />
            <YAxis tickFormatter={axisMoney} width={60} />
            <Tooltip formatter={(v) => money(v)} labelFormatter={(x) => `t = ${(+x).toFixed(2)}y`} />
            <Legend verticalAlign="top" />
            {lines.map(([k, n, o = {}], i) => (
              <Line key={k} dataKey={k} name={n} dot={false} isAnimationActive={false}
                    stroke={COLORS[i]} strokeDasharray={o.dash} strokeWidth={2} />
            ))}
            <Line dataKey="p95" name="PFE 95% (total)" dot={false} isAnimationActive={false}
                  stroke="#999" strokeDasharray="1 3" />
          </LineChart>
        </ResponsiveContainer>
      </section>
      <div className="grid2">
        <section className="card">
          <h3>By netting set</h3>
          <table>
            <thead><tr><th>Set</th><th>CSA</th><th>EAD</th><th>EAD, no netting</th><th>Peak EE</th></tr></thead>
            <tbody>
              {setIds.map((id) => {
                const s = r.netting_sets[id];
                return (
                  <tr key={id}><td>{id}</td><td>{s.collateralised ? "yes" : "no"}</td>
                    <td>{money(s.profile.ead)}</td><td>{money(s.gross.ead)}</td><td>{money(s.profile.peak_ee)}</td></tr>
                );
              })}
            </tbody>
          </table>
        </section>
        <section className="card">
          <h3>Who drives the exposure (EPE, 1Y)</h3>
          <ResponsiveContainer width="100%" height={Math.max(120, 36 * bars.length)}>
            <BarChart data={bars} layout="vertical" margin={{ left: 10, right: 20 }}>
              <CartesianGrid stroke="#eee" horizontal={false} />
              <XAxis type="number" tickFormatter={axisMoney} />
              <YAxis type="category" dataKey="name" width={50} />
              <ReferenceLine x={0} stroke="#999" />
              <Tooltip formatter={(v) => money(v)} />
              <Bar dataKey="v" name="EPE contribution" fill="#1f4e79" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
          <p className="note">A negative bar means the trade hedges the rest of its netting set. Bars show exposure before any CSA.</p>
        </section>
      </div>
      <section className="card">
        <h3>Exposure by netting set (EE, after CSA)</h3>
        <ResponsiveContainer width="100%" height={260}>
          <LineChart data={rows(t, Object.fromEntries(setIds.map((id) => [id, r.netting_sets[id].profile.ee])))}
                     margin={{ top: 5, right: 20, bottom: 20, left: 10 }}>
            <CartesianGrid stroke="#eee" />
            <XAxis dataKey="t" type="number" domain={[0, "dataMax"]} tickFormatter={(x) => `${x}y`} />
            <YAxis tickFormatter={axisMoney} width={60} />
            <Tooltip formatter={(v) => money(v)} labelFormatter={(x) => `t = ${(+x).toFixed(2)}y`} />
            <Legend verticalAlign="top" />
            {setIds.map((id, i) => (
              <Line key={id} dataKey={id} dot={false} isAnimationActive={false} stroke={COLORS[i % COLORS.length]} strokeWidth={2} />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </section>
      <section className="card">
        <h3>Trades</h3>
        <table>
          <thead><tr><th>Trade</th><th>Set</th><th>Direction</th><th>Notional</th><th>Dates</th><th>Fixed rate</th><th>EPE contribution</th></tr></thead>
          <tbody>
            {r.trades.map((x) => (
              <tr key={x.id}><td>{x.id}</td><td>{x.netting_set}</td><td>{x.pay_fixed ? "Pay fixed" : "Receive fixed"}</td>
                <td>{money(x.notional)}</td><td>{x.start}y to {x.end}y</td>
                <td>{(x.fixed_rate * 100).toFixed(2)}%</td><td>{money(x.epe_contribution)}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
