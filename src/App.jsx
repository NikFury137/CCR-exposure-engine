import React, { useEffect, useState } from "react";
import Inputs, { DEFAULTS } from "./Inputs.jsx";
import Results from "./Results.jsx";
import Charts from "./Charts.jsx";
import PortfolioInputs, { DEFAULT_SETS, DEFAULT_TRADES } from "./PortfolioInputs.jsx";
import PortfolioResults from "./PortfolioResults.jsx";
import CalibrationCard, { DEFAULT_QUOTES } from "./CalibrationCard.jsx";

export default function App() {
  const [params, setParams] = useState(DEFAULTS);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState("single");
  const [trades, setTrades] = useState(DEFAULT_TRADES);
  const [sets, setSets] = useState(DEFAULT_SETS);
  const [calibrate, setCalibrate] = useState(false);
  const [quotes, setQuotes] = useState(DEFAULT_QUOTES);

  const run = async (p = params, over = {}) => {
    const m = over.mode ?? mode;
    const cal = over.calibrate ?? calibrate;
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...p, calibrate: cal, swaptions: over.quotes ?? quotes,
          ...(m === "portfolio" ? { trades: over.trades ?? trades, netting_sets: over.sets ?? sets } : {}),
        }),
      });
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`the server returned an error page (HTTP ${res.status}): ${text.slice(0, 120)}`);
      }
      if (!res.ok) throw new Error(data.detail ? `${data.error}\n${data.detail}` : data.error || `HTTP ${res.status}`);
      setResult(data);
      setParams(data.params); // show the values the server actually used
    } catch (e) {
      setError(`Run failed: ${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { run(DEFAULTS); }, []);

  return (
    <div className="page">
      <header>
        <h1>CCR Exposure Engine</h1>
        <p>
          Monte Carlo counterparty exposure for interest rate swaps under Hull-White 1F.
          Change the inputs and press Run.
        </p>
        <div className="tabs">
          {[["single", "One swap"], ["portfolio", "Portfolio"]].map(([k, label]) => (
            <button key={k} type="button" disabled={loading} className={mode === k ? "tab on" : "tab"}
                    onClick={() => { setMode(k); setResult(null); run(params, { mode: k }); }}>{label}</button>
          ))}
        </div>
      </header>
      <div className="layout">
        <aside>
          <Inputs params={params} setParams={setParams} loading={loading} mode={mode}
                  calibrate={calibrate} setCalibrate={setCalibrate} quotes={quotes} setQuotes={setQuotes}
                  onRun={() => run()}
                  onReset={() => {
                    setParams(DEFAULTS); setCalibrate(false); setTrades(DEFAULT_TRADES);
                    setSets(DEFAULT_SETS); setQuotes(DEFAULT_QUOTES);
                    run(DEFAULTS, { calibrate: false, quotes: DEFAULT_QUOTES,
                                     trades: DEFAULT_TRADES, sets: DEFAULT_SETS });
                  }} />
        </aside>
        <main>
          {error && <div className="error">{error}</div>}
          {!result && !error && <div className="card">Running the engine…</div>}
          {mode === "portfolio" && (
            <PortfolioInputs trades={trades} sets={sets} setTrades={setTrades} setSets={setSets} />
          )}
          {result && (
            <div className={loading ? "stale" : ""}>
              <CalibrationCard cal={result.calibration} />
              {result.trades ? <PortfolioResults r={result} /> : (
                <>
                  <Results r={result} />
                  <Charts r={result} />
                </>
              )}
            </div>
          )}
        </main>
      </div>
      <footer>
        Hull-White parameters are set by hand unless you tick the calibration box, and the swaption
        quotes are illustrative. CVA assumes no wrong-way risk.
      </footer>
    </div>
  );
}
