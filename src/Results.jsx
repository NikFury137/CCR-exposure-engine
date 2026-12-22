import React from "react";
import { money, pct } from "./format.js";

export default function Results({ r }) {
  const s = r.single;
  const cards = [
    ["Par fixed rate", pct(r.par_rate)],
    ["EPE (1Y)", money(s.epe)],
    ["Effective EPE", money(s.eff_epe)],
    ["EAD", money(s.ead)],
    ["Peak EE", `${money(s.peak_ee)} at ${s.peak_ee_time.toFixed(1)}y`],
    ["Peak PFE 95% / 99%", `${money(s.peak_pfe95)} / ${money(s.peak_pfe99)}`],
    ["CVA", money(r.cva)],
  ];
  const st = r.stress;
  return (
    <>
      <section className="metrics">
        {cards.map(([k, v]) => (
          <div key={k} className="metric"><div className="k">{k}</div><div className="v">{v}</div></div>
        ))}
      </section>
      <div className="grid2">
        <section className="card">
          <h3>Netting and collateral (EPE, 1Y)</h3>
          <table>
            <tbody>
              <tr><td>Two swaps, unnetted</td><td>{money(r.gross.epe)}</td></tr>
              <tr><td>Netted</td><td>{money(r.netted.epe)}</td></tr>
              <tr><td>Netted + CSA</td><td>{money(r.collateralised.epe)}</td></tr>
            </tbody>
          </table>
          <p className="note">The second trade is a 3Y receiver swap at par.</p>
        </section>
        <section className="card">
          <h3>Stress test</h3>
          <table>
            <thead><tr><th>Scenario</th><th>EAD</th><th>Peak EE</th><th>CVA</th></tr></thead>
            <tbody>
              {[["Base", st.base], ["Curve +50bp", st.curve_bump], ["Vol +50%", st.vol_bump]].map(([n, v]) => (
                <tr key={n}><td>{n}</td><td>{money(v.ead)}</td><td>{money(v.peak_ee)}</td><td>{money(v.cva)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
