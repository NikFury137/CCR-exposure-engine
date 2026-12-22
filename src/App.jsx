import React, { useEffect, useRef, useState } from "react";
import Setup from "./Setup.jsx";
import Results from "./Results.jsx";
import { DEFAULT_STATE, fromHash, requestBody, toHash } from "./state.js";
import { haptic, hapticsOn, setHaptics } from "./haptics.js";
import { Choice, Switch } from "./ui.jsx";

const PHONE = "(max-width: 899px)";
const start = () => fromHash(window.location.hash) || DEFAULT_STATE;

async function callEngine(body, signal) {
  const res = await fetch("/api/run", {
    method: "POST", headers: { "Content-Type": "application/json" }, body, signal,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { throw new Error(`HTTP ${res.status}: ${text.slice(0, 120)}`); }
  if (!res.ok) throw new Error([data.error || `HTTP ${res.status}`, data.detail].filter(Boolean).join("\n"));
  return data;
}

export default function App() {
  const [s, setS] = useState(start);
  const [runs, setRuns] = useState({}); // latest run of each mode: { body, result, previous }
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE).matches);
  const [note, setNote] = useState("");
  const [buzz, setBuzz] = useState(hapticsOn);
  const sheet = useRef(null);
  const pending = useRef(null);
  const latest = useRef(s);
  latest.current = s;

  const set = (patch) => setS((old) => ({ ...old, ...patch }));
  const run = async (state = latest.current, { quiet = false } = {}) => {
    pending.current?.abort();
    const ctl = new AbortController();
    pending.current = ctl;
    const body = JSON.stringify(requestBody(state));
    setLoading(true);
    setError("");
    try {
      const result = await callEngine(body, ctl.signal);
      if (pending.current !== ctl) return;
      setRuns((old) => {
        const before = old[state.mode]?.result;
        return { ...old, [state.mode]: { body, result, previous: (before?.total || before?.single)?.ead } };
      });
      if (!quiet) haptic("done");
    } catch (e) {
      if (pending.current !== ctl) return;
      setError(e.message);
      if (!quiet) haptic("error");
    } finally {
      if (pending.current === ctl) setLoading(false);
    }
  };

  useEffect(() => { run(start(), { quiet: true }); }, []);
  useEffect(() => {
    const mq = window.matchMedia(PHONE);
    const on = () => setPhone(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    if (!note) return undefined;
    const t = setTimeout(() => setNote(""), 4000);
    return () => clearTimeout(t);
  }, [note]);

  const current = runs[s.mode];
  const changed = !!current && current.body !== JSON.stringify(requestBody(s));
  const load = (next) => { setS(next); sheet.current?.close(); run(next); window.scrollTo(0, 0); };
  const runNow = () => {
    haptic("select");
    document.activeElement?.blur?.(); // save a value that is still being typed
    setTimeout(() => { sheet.current?.close(); window.scrollTo(0, 0); run(); }, 0);
  };
  const share = async () => {
    const url = window.location.href.split("#")[0] + toHash(s);
    try {
      if (phone && navigator.share) { await navigator.share({ title: "CCR exposure", url }); return; }
      await navigator.clipboard.writeText(url);
      setNote("Link copied. It opens with these inputs.");
    } catch (e) {
      if (e.name === "AbortError") return; // closed the share menu
      window.history.replaceState(null, "", toHash(s));
      setNote("The link is in your address bar.");
    }
  };

  const setup = <Setup s={s} set={set} onExample={load} loading={loading} />;
  const runLabel = loading ? "Running" : changed ? "Run with changes" : "Run again";

  return (
    <div className="page">
      <header>
        <p className="name">CCR Exposure Engine</p>
        <Choice label="What to measure" value={s.mode} options={[["single", "One swap"], ["portfolio", "Portfolio"]]}
                onChange={(mode) => {
                  const next = { ...s, mode };
                  setS(next);
                  setError("");
                  if (!runs[mode]) run(next);
                }} />
        <button type="button" className="quiet" onClick={share}>Share</button>
      </header>

      <div className="layout">
        {!phone && (
          <aside aria-label="Inputs">
            {setup}
            <div className="run"><button type="button" className="primary" onClick={runNow} disabled={loading}>{runLabel}</button>
              <button type="button" className="quiet" disabled={loading} onClick={() => load({ ...DEFAULT_STATE, mode: s.mode })}>Reset</button></div>
          </aside>
        )}
        <main aria-busy={loading}>
          {error && (
            <div className="error" role="alert"><p><b>The run did not finish.</b> Your inputs are still here.</p>
              <button type="button" className="quiet" onClick={() => run()}>Try again</button>
              <details><summary>Technical details</summary><pre>{error}</pre></details></div>
          )}
          {changed && !loading && <p className="changed" role="status">You changed the inputs. These results are from the run before.</p>}
          {!current && !error && <p className="waiting" role="status">Simulating rates and pricing the trades…</p>}
          {current && <div className={loading || changed ? "stale" : ""}><Results key={s.mode} r={current.result} previous={current.previous} /></div>}
          <footer>
            <p>Teaching model, not for live risk decisions. Swaption quotes are illustrative, and default is assumed unrelated to rates.</p>
            {phone && <Switch label="Vibration, where the phone supports it" checked={buzz} onChange={(v) => { setHaptics(v); setBuzz(v); }} />}
          </footer>
        </main>
      </div>

      {phone && (
        <>
          <div className="dock">
            <button type="button" className="secondary" onClick={() => { haptic("select"); sheet.current.showModal(); }}>Edit inputs</button>
            <button type="button" className="primary" onClick={runNow} disabled={loading}>{runLabel}</button>
          </div>
          <dialog ref={sheet} aria-label="Inputs">
            <div className="sheet-head"><h2>Inputs</h2>
              <button type="button" className="quiet" onClick={() => sheet.current.close()}>Close</button></div>
            <div className="sheet-body">{setup}
              <button type="button" className="quiet" disabled={loading} onClick={() => load({ ...DEFAULT_STATE, mode: s.mode })}>Reset everything</button></div>
            <div className="sheet-foot"><button type="button" className="primary" onClick={runNow} disabled={loading}>{runLabel}</button></div>
          </dialog>
        </>
      )}
      <p className={note ? "toast on" : "toast"} role="status">{note}</p>
    </div>
  );
}
