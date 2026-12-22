import React from "react";

export const DEFAULT_QUOTES = [
  { expiry: 1, tenor: 2, vol_bp: 78 },
  { expiry: 1, tenor: 5, vol_bp: 80 },
  { expiry: 2, tenor: 5, vol_bp: 79 },
  { expiry: 3, tenor: 5, vol_bp: 76 },
  { expiry: 5, tenor: 2, vol_bp: 72 },
  { expiry: 5, tenor: 5, vol_bp: 70 },
];

// Quote editor, shown in the side panel when calibration is on.
export function QuoteEditor({ quotes, setQuotes }) {
  const up = (i, v) => setQuotes(quotes.map((q, j) => (j === i ? { ...q, vol_bp: v } : q)));
  return (
    <table className="edit quotes">
      <thead><tr><th>Expiry</th><th>Swap</th><th>Vol (bp)</th></tr></thead>
      <tbody>
        {quotes.map((q, i) => (
          <tr key={i}>
            <td>{q.expiry}y</td><td>{q.tenor}y</td>
            <td><input type="number" step="1" value={q.vol_bp}
                       onChange={(e) => up(i, parseFloat(e.target.value) || q.vol_bp)} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function CalibrationCard({ cal }) {
  if (!cal) return null;
  return (
    <section className="card">
      <h3>Calibration to swaption vols</h3>
      <p className="note" style={{ marginTop: 0 }}>
        Fitted a = {(cal.a * 100).toFixed(2)}% and σ = {(cal.sigma * 100).toFixed(3)}%.
        Typical miss (RMSE) {cal.rmse_bp.toFixed(1)} bp. The quotes are illustrative, not live market data.
      </p>
      <table>
        <thead><tr><th>Swaption</th><th>Market (bp)</th><th>Model (bp)</th><th>Miss (bp)</th></tr></thead>
        <tbody>
          {cal.quotes.map((q) => (
            <tr key={`${q.expiry}x${q.tenor}`}>
              <td>{q.expiry}y into {q.tenor}y</td><td>{q.market_bp.toFixed(1)}</td>
              <td>{q.model_bp.toFixed(1)}</td><td>{q.error_bp > 0 ? "+" : ""}{q.error_bp.toFixed(1)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
