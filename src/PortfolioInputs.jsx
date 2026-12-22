import React from "react";

export const DEFAULT_SETS = [
  { id: "NS1", collateralised: true, threshold: 100000, mta: 25000, mpor_days: 10 },
  { id: "NS2", collateralised: false, threshold: 100000, mta: 25000, mpor_days: 10 },
];

export const DEFAULT_TRADES = [
  { id: "T1", netting_set: "NS1", pay_fixed: true, notional: 10000000, start: 0, end: 5 },
  { id: "T2", netting_set: "NS1", pay_fixed: false, notional: 10000000, start: 0, end: 3 },
  { id: "T3", netting_set: "NS2", pay_fixed: true, notional: 5000000, start: 1, end: 8 },
];

// First unused name, so adding after a delete never repeats one.
const nextId = (prefix, items) => {
  let n = 1;
  while (items.some((x) => x.id === `${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
};

const num = (v, fallback) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : fallback);

export default function PortfolioInputs({ trades, sets, setTrades, setSets }) {
  const upTrade = (i, patch) => setTrades(trades.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const upSet = (i, patch) => setSets(sets.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const addTrade = () => {
    if (trades.length >= 20) return;
    setTrades([...trades, { id: nextId("T", trades), netting_set: sets[0].id, pay_fixed: true,
                            notional: 10000000, start: 0, end: 5 }]);
  };
  const addSet = () => {
    if (sets.length >= 5) return;
    setSets([...sets, { id: nextId("NS", sets), collateralised: false, threshold: 100000,
                        mta: 25000, mpor_days: 10 }]);
  };
  const removeSet = (i) => {
    const gone = sets[i].id;
    const rest = sets.filter((_, j) => j !== i);
    setSets(rest);
    setTrades(trades.map((t) => (t.netting_set === gone ? { ...t, netting_set: rest[0].id } : t)));
  };

  return (
    <div className="card portfolio-inputs">
      <h3>Netting sets and CSAs</h3>
      <div className="scroll">
        <table className="edit wide">
          <thead>
            <tr><th>Name</th><th>CSA</th><th>Threshold ($)</th><th>Min transfer ($)</th><th>MPoR (days)</th><th /></tr>
          </thead>
          <tbody>
            {sets.map((s, i) => (
              <tr key={i}>
                <td><input value={s.id} maxLength={20}
                           onChange={(e) => {
                             const id = e.target.value || s.id;
                             if (sets.some((o, j) => j !== i && o.id === id)) return; // names must differ
                             setTrades(trades.map((t) => (t.netting_set === s.id ? { ...t, netting_set: id } : t)));
                             upSet(i, { id });
                           }} /></td>
                <td><input type="checkbox" checked={s.collateralised}
                           onChange={(e) => upSet(i, { collateralised: e.target.checked })} /></td>
                <td><input type="number" step="25000" disabled={!s.collateralised} value={s.threshold}
                           onChange={(e) => upSet(i, { threshold: num(e.target.value, s.threshold) })} /></td>
                <td><input type="number" step="5000" disabled={!s.collateralised} value={s.mta}
                           onChange={(e) => upSet(i, { mta: num(e.target.value, s.mta) })} /></td>
                <td><input type="number" step="1" disabled={!s.collateralised} value={s.mpor_days}
                           onChange={(e) => upSet(i, { mpor_days: num(e.target.value, s.mpor_days) })} /></td>
                <td>{sets.length > 1 && <button type="button" className="x" onClick={() => removeSet(i)}>x</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="secondary small" onClick={addSet} disabled={sets.length >= 5}>Add netting set</button>

      <h3 style={{ marginTop: 16 }}>Trades</h3>
      <div className="scroll">
        <table className="edit wide">
          <thead>
            <tr><th>Name</th><th>Netting set</th><th>Direction</th><th>Notional ($)</th>
                <th>Starts (y)</th><th>Ends (y)</th><th>Fixed rate (%)</th><th /></tr>
          </thead>
          <tbody>
            {trades.map((t, i) => (
              <tr key={i}>
                <td><input value={t.id} maxLength={20} onChange={(e) => upTrade(i, { id: e.target.value || t.id })} /></td>
                <td><select value={t.netting_set} onChange={(e) => upTrade(i, { netting_set: e.target.value })}>
                  {sets.map((s) => <option key={s.id}>{s.id}</option>)}</select></td>
                <td><select value={t.pay_fixed ? "pay" : "rec"}
                            onChange={(e) => upTrade(i, { pay_fixed: e.target.value === "pay" })}>
                  <option value="pay">Pay fixed</option><option value="rec">Receive fixed</option></select></td>
                <td><input type="number" step="1000000" value={t.notional}
                           onChange={(e) => upTrade(i, { notional: num(e.target.value, t.notional) })} /></td>
                <td><input type="number" min="0" max="9" step="1" value={t.start}
                           onChange={(e) => upTrade(i, { start: num(e.target.value, t.start) })} /></td>
                <td><input type="number" min="1" max="10" step="1" value={t.end}
                           onChange={(e) => upTrade(i, { end: num(e.target.value, t.end) })} /></td>
                <td><input type="number" step="0.05" placeholder="par" value={t.fixed_rate == null ? "" : +(t.fixed_rate * 100).toFixed(4)}
                           onChange={(e) => upTrade(i, { fixed_rate: e.target.value === "" ? null : num(e.target.value, 0) / 100 })} /></td>
                <td>{trades.length > 1 && <button type="button" className="x"
                                                   onClick={() => setTrades(trades.filter((_, j) => j !== i))}>x</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="secondary small" onClick={addTrade} disabled={trades.length >= 20}>Add trade</button>
      <p className="note">Leave the fixed rate empty to solve it to par. Start and end are whole years, up to 10. Press Run in the side panel.</p>
    </div>
  );
}
