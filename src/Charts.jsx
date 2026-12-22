import React from "react";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from "recharts";
import { axisMoney, money, rows } from "./format.js";

const COLORS = ["#1f4e79", "#c0504d", "#7f7f7f", "#2e7d32", "#b8860b"];

function Chart({ title, data, lines, yFmt = axisMoney, tipFmt = money, height = 300 }) {
  return (
    <section className="card">
      <h3>{title}</h3>
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data} margin={{ top: 5, right: 20, bottom: 20, left: 10 }}>
          <CartesianGrid stroke="#eee" />
          <XAxis dataKey="t" type="number" domain={[0, "dataMax"]} tickFormatter={(t) => `${t}y`}
                 label={{ value: "Years", position: "insideBottom", offset: -10 }} />
          <YAxis tickFormatter={yFmt} width={60} />
          <Tooltip formatter={(v) => tipFmt(v)} labelFormatter={(t) => `t = ${(+t).toFixed(2)}y`} />
          <Legend verticalAlign="top" />
          {lines.map(([key, name, opts = {}], i) => (
            <Line key={key} dataKey={key} name={name} dot={false} isAnimationActive={false}
                  stroke={opts.color || COLORS[i % COLORS.length]}
                  strokeDasharray={opts.dash} strokeWidth={opts.width || 2} />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </section>
  );
}

function PathChart({ title, times, paths, yFmt, tipFmt }) {
  const series = Object.fromEntries(paths.map((p, i) => [`p${i}`, p]));
  const data = rows(times, series);
  return (
    <section className="card">
      <h3>{title}</h3>
      <ResponsiveContainer width="100%" height={260}>
        <LineChart data={data} margin={{ top: 5, right: 20, bottom: 20, left: 10 }}>
          <CartesianGrid stroke="#eee" />
          <XAxis dataKey="t" type="number" domain={[0, "dataMax"]} tickFormatter={(t) => `${t}y`} />
          <YAxis tickFormatter={yFmt} width={60} />
          <Tooltip formatter={(v) => tipFmt(v)} labelFormatter={(t) => `t = ${(+t).toFixed(2)}y`} />
          {paths.map((_, i) => (
            <Line key={i} dataKey={`p${i}`} dot={false} isAnimationActive={false}
                  stroke="#1f4e79" strokeOpacity={0.35} strokeWidth={1} legendType="none" />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </section>
  );
}

export default function Charts({ r }) {
  const t = r.times;
  const s = r.single;
  return (
    <>
      <Chart title="Exposure profile"
             data={rows(t, { ee: s.ee, eee: s.eee, p95: s.pfe95, p99: s.pfe99 })}
             lines={[["ee", "EE"], ["eee", "Effective EE", { dash: "6 3" }],
                     ["p95", "PFE 95%"], ["p99", "PFE 99%", { dash: "2 2" }]]} />
      <div className="grid2">
        <PathChart title="Short-rate paths (sample)" times={t} paths={r.sample_rates}
                   yFmt={(x) => `${(x * 100).toFixed(1)}%`} tipFmt={(x) => `${(x * 100).toFixed(2)}%`} />
        <PathChart title="Swap MtM paths (sample)" times={t} paths={r.sample_mtm}
                   yFmt={axisMoney} tipFmt={money} />
      </div>
      <div className="grid2">
        <Chart title="Netting and collateral (EE)" height={260}
               data={rows(t, { g: r.gross.ee, n: r.netted.ee, c: r.collateralised.ee })}
               lines={[["g", "Two swaps, unnetted"], ["n", "Netted"], ["c", "Netted + CSA"]]} />
        <Chart title="Stress test (EE)" height={260}
               data={rows(t, { b: r.stress.base.ee, cb: r.stress.curve_bump.ee, vb: r.stress.vol_bump.ee })}
               lines={[["b", "Base"], ["cb", "Curve +50bp"], ["vb", "Vol +50%"]]} />
      </div>
      <Chart title="Single vs dual-curve discounting (EE)" height={240}
             data={rows(t, { s: r.single.ee, d: r.dual.ee })}
             lines={[["s", "Single curve"], ["d", "Dual curve (15bp OIS basis)", { dash: "6 3" }]]} />
    </>
  );
}
