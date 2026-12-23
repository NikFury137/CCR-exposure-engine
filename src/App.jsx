import React, { useCallback, useEffect, useRef, useState } from "react";
import InputsPanel from "./InputsPanel.jsx";
import { CompareView, LimitView, PortfolioView, SwapView } from "./views.jsx";
import { callEngine, canShare } from "./platform.js";
import { DEFAULTS, DEFAULT_STATE, compactRun, fromHash, modeOf, readRuns, requestBody, runName, toHash } from "./state.js";
import { delta, mm, money, pct } from "./format.js";
import { useFeedback } from "./useFeedback.js";

const TABS = [["swap", "One swap"], ["portfolio", "Portfolio"], ["compare", "Compare"], ["limit", "Limit"]];
// The runs Compare always offers. The engine supplies their figures.
const STANDARD = [["base", {}], ["vol", { vol_change: 0.5 }], ["shift", { rate_shift: 0.005 }]]
  .map(([id, patch]) => ({ id, state: { ...DEFAULT_STATE, params: { ...DEFAULTS, ...patch } } }));
const MAX_SAVED = 8;

const stored = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* not kept */ } };
const readDevice = () => {
  let d = {};
  try { d = JSON.parse(stored("ccr:device")) || {}; } catch { /* use the defaults */ }
  return { theme: ["light", "dark"].includes(d.theme) ? d.theme : "system", vibrate: d.vibrate !== false };
};
function useMedia(query) {
  const [on, setOn] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mq = matchMedia(query);
    const change = () => setOn(mq.matches);
    mq.addEventListener("change", change);
    return () => mq.removeEventListener("change", change);
  }, [query]);
  return on;
}
const eadOf = (r) => (r.total || r.single).ead;

export default function App() {
  const [s, setS] = useState(() => fromHash(window.location.hash) || DEFAULT_STATE);
  const [runs, setRuns] = useState({});     // last run of each mode: { inputs, body, result, before }
  const [job, setJob] = useState(null);     // { mode, seconds } while the engine works
  const [failure, setFailure] = useState(null); // { mode, reason }
  const [finished, setFinished] = useState("");
  const [errors, setErrors] = useState({});
  const [saved, setSaved] = useState(() => readRuns(stored("ccr:runs")));
  const [standard, setStandard] = useState({}); // id: compact run
  const [cmp, setCmp] = useState({ a: "base", b: "vol", reason: "" });
  const [device, setDeviceState] = useState(readDevice);
  const [note, setNote] = useState("");
  const [revision, setRevision] = useState(0); // remounts the fields after Undo or an example
  const wide = useMedia("(min-width: 1180px)");
  const sysDark = useMedia("(prefers-color-scheme: dark)");
  const [open, setOpen] = useState(wide);
  const feedback = useFeedback(device.vibrate);
  const panel = useRef(null);
  const opener = useRef(null);
  const active = useRef(null);

  const mode = modeOf(s.view);
  const theme = device.theme === "system" ? (sysDark ? "dark" : "light") : device.theme;
  const hasInputs = s.view !== "compare";
  const showPanel = open && hasInputs;
  const modal = showPanel && !wide;
  const set = (patch) => { setFinished(""); setFailure(null); setS((old) => ({ ...old, ...patch })); };
  const setDevice = (patch) => { const next = { ...device, ...patch }; setDeviceState(next); store("ccr:device", next); };
  const setError = useCallback((id, message) => setErrors((old) => {
    if ((old[id] || "") === message) return old;
    const { [id]: _, ...rest } = old;
    return message ? { ...rest, [id]: message } : rest;
  }), []);

  /* Running */
  const run = async (state, first = false) => {
    active.current?.abort();
    const ctl = new AbortController();
    active.current = ctl;
    const m = modeOf(state.view);
    const body = JSON.stringify(requestBody(state));
    setFailure(null); setFinished(""); setJob({ mode: m, seconds: 0 });
    try {
      const result = await callEngine(body, ctl.signal);
      if (active.current !== ctl) return;
      setRuns((old) => ({ ...old, [m]: { inputs: state, body, result, before: old[m] && old[m].body !== body ? old[m] : null } }));
      if (!first) { setFinished(m); feedback.fire("done"); }
    } catch (e) {
      if (active.current !== ctl) return;
      setFailure({ mode: m, reason: e.message });
      if (!first) feedback.fire("fail");
    }
    active.current = null;
    setJob(null);
  };
  const cancel = () => { active.current?.abort(); active.current = null; setJob(null); };
  const started = !!job;
  useEffect(() => {
    if (!started) return undefined;
    const t = setInterval(() => setJob((j) => j && { ...j, seconds: j.seconds + 1 }), 1000);
    return () => clearInterval(t);
  }, [started]);
  // Each mode runs once by itself the first time it is shown.
  const tried = useRef({});
  useEffect(() => {
    if (s.view === "compare" || runs[mode] || tried.current[mode] || job) return;
    tried.current[mode] = true;
    run(s, true);
  }, [s.view, job]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Compare: ask the engine for any standard run it still needs */
  const [asking, setAsking] = useState(false);
  const fillStandard = async () => {
    setAsking(true);
    setCmp((c) => ({ ...c, reason: "" }));
    try {
      for (const x of STANDARD) {
        if (standard[x.id]) continue;
        const result = await callEngine(JSON.stringify(requestBody(x.state)));
        setStandard((old) => ({ ...old, [x.id]: { ...compactRun(x.state, result), id: x.id } }));
      }
    } catch (e) { setCmp((c) => ({ ...c, reason: e.message })); }
    setAsking(false);
  };
  useEffect(() => {
    if (s.view === "compare" && !asking && STANDARD.some((x) => !standard[x.id])) fillStandard();
  }, [s.view]); // eslint-disable-line react-hooks/exhaustive-deps
  const comparable = [...STANDARD.map((x) => standard[x.id]).filter(Boolean), ...saved.map((r) => ({ ...r, id: `saved:${r.name}`, saved: true }))];
  const saveAndCompare = () => {
    const last = runs.single;
    const compact = compactRun(last.inputs, last.result);
    const known = STANDARD.find((x) => runName(x.state) === compact.name);
    if (!known) {
      const next = [...saved.filter((r) => r.name !== compact.name), compact].slice(-MAX_SAVED);
      setSaved(next); store("ccr:runs", next);
    }
    const id = known ? known.id : `saved:${compact.name}`;
    setCmp({ a: id === "base" ? "vol" : "base", b: id, reason: "" });
    go("compare");
  };
  const removeSaved = (id) => {
    const next = saved.filter((r) => `saved:${r.name}` !== id);
    setSaved(next); store("ccr:runs", next); setCmp({ a: "base", b: "vol", reason: "" });
  };

  /* Moving around */
  const go = (view) => { setS((old) => ({ ...old, view })); setFinished(""); if (!wide) setOpen(false); window.scrollTo(0, 0); };
  const toggle = () => {
    if (!open) opener.current = document.activeElement;
    setOpen(!open);
  };
  // A docked panel closes when the window narrows, rather than turning into a sheet over the page.
  const wasWide = useRef(wide);
  useEffect(() => { if (wasWide.current && !wide) setOpen(false); wasWide.current = wide; }, [wide]);
  const wasModal = useRef(false);
  useEffect(() => {
    if (modal) panel.current?.focus();
    else if (wasModal.current) opener.current?.focus?.();
    wasModal.current = modal;
    document.body.style.overflow = modal ? "hidden" : "";
  }, [modal]);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  useEffect(() => {
    if (!note) return undefined;
    const t = setTimeout(() => setNote(""), 5000);
    return () => clearTimeout(t);
  }, [note]);

  /* What the status line says. Nothing here is stored, it follows from the above. */
  const last = runs[mode];
  const bad = Object.keys(errors).filter((id) => id !== "limit");
  const dirty = !!last && last.body !== JSON.stringify(requestBody(s));
  const running = job?.mode === mode;
  const failed = failure?.mode === mode;
  const showBad = () => {
    feedback.fire("fail");
    setOpen(true);
    setTimeout(() => {
      const el = [...(panel.current?.querySelectorAll('[aria-invalid="true"]') || [])][0];
      for (let d = el?.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
      el?.focus();
    }, 50);
  };
  const runNow = () => { if (bad.length) { showBad(); return; } if (!wide) setOpen(false); run(s); };
  const replace = (next) => { setRevision((n) => n + 1); setErrors({}); set(next); };
  const undo = () => { const { view, limit, ...inputs } = last.inputs; replace(inputs); };
  const example = (state) => { const next = { ...state, limit: s.limit }; replace(next); if (!wide) setOpen(false); tried.current[modeOf(next.view)] = true; run(next); window.scrollTo(0, 0); };
  const old = last ? " Figures below are from the last run." : "";
  let st = null;
  if (running) st = { kind: "running", title: last ? "Running." : "Running the first simulation.", text: `${s.params.n_paths.toLocaleString("en-US")} paths, ${job.seconds}s so far.${old}`, acts: last && [["link", "Cancel", cancel]] };
  else if (failed) st = { kind: "failed", title: "The run failed.", text: `${failure.reason} Your inputs are kept.${old}`, acts: [["btn primary", "Try again", () => run(s)], ...(dirty ? [["link", "Undo changes", undo]] : [])] };
  else if (bad.length) st = { kind: "invalid", title: bad.length === 1 ? "One input is out of range." : `${bad.length} inputs are out of range.`, text: `Fix ${bad.length === 1 ? "it" : "them"} to run again.${old}`, acts: [["btn primary", "Show me", showBad], ...(last ? [["link", "Undo changes", undo]] : [])] };
  else if (dirty) st = { kind: "changed", title: "Inputs changed, not run yet.", text: `${mode === "single" ? `${runName(s)}.` : ""}${old}`, acts: [["btn primary", "Run", runNow], ["link", "Undo changes", undo]] };
  else if (!last && job) st = { kind: "running", title: "Next in line.", text: "This view runs as soon as the current run finishes." };
  else if (!last) st = { kind: "changed", title: "Not run yet.", text: "", acts: [["btn primary", "Run", runNow]] };
  else if (finished === mode) st = { kind: "finished", title: "Run finished.", text: mode === "single" ? `${runName(last.inputs)}.` : "", acts: [...(mode === "single" ? [["btn primary", "Compare", saveAndCompare]] : []), ["link", "Dismiss", () => setFinished("")]] };
  if (s.view === "compare") {
    st = asking ? { kind: "running", title: "Running the standard cases.", text: "Base case, volatility up 50% and rates up 50bp." }
      : cmp.reason ? { kind: "failed", title: "The run failed.", text: cmp.reason, acts: [["btn primary", "Try again", fillStandard]] } : null;
  }
  const pulse = st && ["failed", "invalid"].includes(st.kind) ? feedback.cue("fail") : "";
  const stale = running || dirty || failed || bad.length ? ", from the last run" : "";
  let moved = "";
  if (last?.before && !dirty) {
    const [x, y] = [eadOf(last.before.result), eadOf(last.result)];
    const names = mode === "single" ? `${runName(last.before.inputs)} to ${runName(last.inputs)[0].toLowerCase()}${runName(last.inputs).slice(1)}: ` : "";
    moved = `${names}EAD went from ${money(x)} to ${money(y)}, ${Math.abs(y - x) < 50 ? "no real change" : `a change of ${delta(y - x)}`}.`;
  }

  const share = async () => {
    const url = window.location.href.split("#")[0] + toHash(s);
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) { await navigator.share({ title: "CCR exposure", url }); return; }
      await navigator.clipboard.writeText(url);
      setNote("Link copied. It opens with these inputs.");
    } catch (e) {
      if (e.name === "AbortError") return;
      window.history.replaceState(null, "", toHash(s));
      setNote("The link is in the address bar.");
    }
  };
  const trap = (e) => {
    if (!modal) return;
    if (e.key === "Escape") { toggle(); return; }
    if (e.key !== "Tab") return;
    const f = [...panel.current.querySelectorAll("button:not(:disabled),input,select,summary")].filter((x) => x.checkVisibility?.() ?? true);
    const [a, z] = [f[0], f[f.length - 1]];
    if (e.shiftKey && [a, panel.current].includes(document.activeElement)) { e.preventDefault(); z.focus(); }
    else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  };

  const swap = last && mode === "single" ? last : null;
  const [head1, head2] = s.view === "compare" ? ["Two runs, side by side", `${comparable.length} to choose from`]
    : mode === "portfolio" ? [`Portfolio, ${(last?.inputs || s).trades.length} trades`, "One counterparty"]
      : swap ? [`${mm(swap.inputs.params.notional)} swap, ${swap.inputs.params.maturity} years`, `You ${swap.inputs.params.pay_fixed ? "pay" : "receive"} fixed at ${pct(swap.result.fixed_rate)}`]
        : [`${mm(s.params.notional)} swap, ${s.params.maturity} years`, `You ${s.params.pay_fixed ? "pay" : "receive"} fixed`];
  const behind = modal ? { inert: "" } : {};
  const runOff = running || (!!last && !dirty && !failed && !bad.length);

  return (
    <div className="cx" data-theme={theme}>
      <header className="top" {...behind}>
        <span className="product">CCR Exposure Engine</span>
        <nav className="tabs" aria-label="Views">
          {TABS.map(([id, name]) => <button type="button" key={id} aria-current={s.view === id ? "page" : "false"} onClick={() => go(id)}>{name}</button>)}
        </nav>
        <div className="terms"><strong>{head1}</strong><span className="muted">{head2}</span></div>
        {hasInputs && <button type="button" className="btn" aria-expanded={open} onClick={toggle}>Inputs</button>}
      </header>
      {st && (
        <div className={`status ${st.kind} ${pulse}`} role={["failed", "invalid"].includes(st.kind) ? "alert" : "status"} {...behind}>
          <p><strong>{st.title}</strong> {st.text}</p>
          {st.acts && <div className="acts">{st.acts.map(([cls, name, go2]) => <button type="button" className={cls} key={name} onClick={go2}>{name}</button>)}</div>}
          {st.kind === "running" && <div className="bar" role="progressbar" aria-label="Simulation running" />}
        </div>
      )}
      <div className={`body ${showPanel && wide ? "docked" : ""}`}>
        <main aria-busy={!!job || asking} {...behind}>
          {s.view === "swap" && last && <SwapView r={last.result} inputs={last.inputs} stale={stale} moved={moved} feedback={feedback} />}
          {s.view === "limit" && last && <LimitView r={last.result} limit={s.limit} setLimit={(limit) => setS((x) => ({ ...x, limit }))} setError={setError} feedback={feedback} />}
          {s.view === "portfolio" && last && <PortfolioView r={last.result} stale={stale} moved={moved} feedback={feedback} />}
          {s.view === "compare" && comparable.length > 1 && <CompareView runs={comparable} a={cmp.a} b={cmp.b} onRemove={removeSaved}
            setA={(a) => setCmp({ ...cmp, a })} setB={(b) => setCmp({ ...cmp, b })} />}
          <footer className="note">
            <p>A teaching model, not for live risk decisions. Default is assumed to be unrelated to rates.</p>
            {canShare && s.view !== "compare" && <button type="button" className="link" onClick={share}>Share these inputs as a link</button>}
            <p role="status">{note}</p>
          </footer>
        </main>
        {showPanel && (
          <>
            {modal && <div className="scrim" onClick={toggle} />}
            <aside className="panel" role={modal ? "dialog" : "complementary"} aria-modal={modal || undefined} aria-label="Inputs" tabIndex={-1} ref={panel} onKeyDown={trap}>
              <div className="panel-head"><h2>Inputs</h2><button type="button" className="link" onClick={toggle}>Close</button></div>
              <InputsPanel key={`${mode}-${revision}`} s={s} set={set} ran={last?.inputs} fairRate={swap && !dirty ? swap.result.par_rate : null} setError={setError} onExample={example}
                device={device} setDevice={setDevice} footer={(
                  <><button type="button" className="btn" onClick={undo} disabled={!last || (!dirty && !bad.length)}>Undo</button>
                    <button type="button" className="btn primary" onClick={runNow} disabled={runOff}>{running ? "Running" : runOff ? "Up to date" : "Run"}</button></>
                )} />
            </aside>
          </>
        )}
      </div>
    </div>
  );
}
