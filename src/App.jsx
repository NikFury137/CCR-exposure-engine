import React, { useEffect, useState } from "react";
import Inputs, { DEFAULTS } from "./Inputs.jsx";
import Results from "./Results.jsx";
import Charts from "./Charts.jsx";

export default function App() {
  const [params, setParams] = useState(DEFAULTS);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const run = async (p = params) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(p),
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
          Monte Carlo counterparty exposure for an interest rate swap under Hull-White 1F.
          Change the inputs and press Run.
        </p>
      </header>
      <div className="layout">
        <aside>
          <Inputs params={params} setParams={setParams} loading={loading}
                  onRun={() => run()} onReset={() => { setParams(DEFAULTS); run(DEFAULTS); }} />
        </aside>
        <main>
          {error && <div className="error">{error}</div>}
          {!result && !error && <div className="card">Running the engine…</div>}
          {result && (
            <div className={loading ? "stale" : ""}>
              <Results r={result} />
              <Charts r={result} />
            </div>
          )}
        </main>
      </div>
      <footer>
        Hull-White parameters are set by hand, not calibrated. CVA assumes no wrong-way risk.
      </footer>
    </div>
  );
}
