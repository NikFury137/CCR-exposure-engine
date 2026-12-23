// Inputs, limits, examples and link sharing. No React here, so it can be tested with node.

export const DEFAULTS = {
  maturity: 5, notional: 10000000, pay_fixed: true, a: 0.05, sigma: 0.01,
  n_paths: 5000, seed: 20260531, threshold: 100000, mta: 25000, mpor_days: 10,
  cds_spread: 0.015, lgd: 0.6, fixed_rate: null, vol_change: 0, rate_shift: 0,
};

// Same limits as LIMITS in ccr/web.py: [min, max]
export const LIMITS = {
  maturity: [3, 10], notional: [1e6, 1e9], a: [0.005, 0.5], sigma: [0.001, 0.05],
  n_paths: [500, 10000], seed: [0, 2147483647], threshold: [0, 1e7], mta: [0, 1e6],
  mpor_days: [1, 40], cds_spread: [0, 0.1], lgd: [0.05, 1], fixed_rate: [-0.02, 0.2],
  vol_bp: [5, 400], vol_change: [-0.9, 3], rate_shift: [-0.03, 0.03],
};
export const LIMIT_RANGE = [1e3, 1e9];
export const MAX_TRADES = 20;
export const MAX_SETS = 5;

export const DEFAULT_QUOTES = [[1, 2, 78], [1, 5, 80], [2, 5, 79], [3, 5, 76], [5, 2, 72], [5, 5, 70]]
  .map(([expiry, tenor, vol_bp]) => ({ expiry, tenor, vol_bp }));

const set = (id, collateralised, threshold = 100000) =>
  ({ id, collateralised, threshold, mta: 25000, mpor_days: 10 });
const trade = (id, netting_set, pay_fixed, notional, start, end) =>
  ({ id, netting_set, pay_fixed, notional, start, end, fixed_rate: null });

export const DEFAULT_STATE = {
  view: "swap", limit: null, params: DEFAULTS, calibrate: false, quotes: DEFAULT_QUOTES,
  sets: [set("NS1", true), set("NS2", false)],
  trades: [trade("T1", "NS1", true, 10e6, 0, 5), trade("T2", "NS1", false, 10e6, 0, 3),
           trade("T3", "NS2", true, 5e6, 1, 8)],
};

export const EXAMPLES = [
  { name: "Single 5 year swap", state: { ...DEFAULT_STATE } },
  { name: "Long swap, weak counterparty",
    state: { ...DEFAULT_STATE, params: { ...DEFAULTS, maturity: 10, cds_spread: 0.04 } } },
  { name: "Mixed book, two netting sets", state: { ...DEFAULT_STATE, view: "portfolio" } },
  { name: "Hedged book under one CSA",
    state: { ...DEFAULT_STATE, view: "portfolio", sets: [set("NS1", true, 0)],
             trades: [trade("T1", "NS1", true, 50e6, 0, 7), trade("T2", "NS1", false, 40e6, 0, 7),
                      trade("T3", "NS1", false, 10e6, 0, 4)] } },
];

/** Read "10m", "250k", "1.5bn" or "10,000,000". Returns NaN when it is not a number. */
export function parseAmount(text) {
  const m = String(text).trim().toLowerCase().replace(/[$,\s%]/g, "")
    .match(/^(-?(?:\d+\.?\d*|\.\d+))(k|mm|mn|m|bn|b)?$/);
  if (!m) return NaN;
  return Number(m[1]) * ({ k: 1e3, m: 1e6, mm: 1e6, mn: 1e6, b: 1e9, bn: 1e9 }[m[2]] || 1);
}

/** The request the server needs. Two equal requests give equal results. */
export const VIEWS = ["swap", "portfolio", "compare", "limit"];
export const modeOf = (view) => (view === "portfolio" ? "portfolio" : "single");

export function requestBody(s, mode = modeOf(s.view)) {
  return {
    ...s.params, calibrate: s.calibrate,
    ...(s.calibrate ? { swaptions: s.quotes } : {}),
    ...(mode === "portfolio" ? { trades: s.trades, netting_sets: s.sets } : {}),
  };
}

/** First unused name, so adding after a delete never repeats one. */
export function nextId(prefix, items) {
  let n = 1;
  while (items.some((x) => x.id === `${prefix}${n}`)) n += 1;
  return `${prefix}${n}`;
}

const clamp = (v, [lo, hi], fallback) => {
  const n = typeof v === "number" ? v : NaN;
  return Number.isFinite(n) ? Math.min(Math.max(n, lo), hi) : fallback;
};
const uniqueNames = (items) => {
  const seen = new Set();
  return items.filter((x) => x && typeof x.id === "string" && x.id && !seen.has(x.id) && seen.add(x.id));
};

/** Turn anything (such as an edited link) into a state the page can show. */
export function cleanState(raw) {
  if (!raw || typeof raw !== "object") return DEFAULT_STATE;
  const params = { ...DEFAULTS };
  for (const k of Object.keys(DEFAULTS)) {
    if (k === "pay_fixed") params[k] = raw.params?.[k] !== false;
    else params[k] = clamp(raw.params?.[k], LIMITS[k], DEFAULTS[k]);
  }
  const list = (x) => (Array.isArray(x) ? x : []);
  let sets = uniqueNames(list(raw.sets)).slice(0, MAX_SETS).map((s) => ({
    id: s.id.slice(0, 20), collateralised: !!s.collateralised,
    threshold: clamp(s.threshold, LIMITS.threshold, 100000),
    mta: clamp(s.mta, LIMITS.mta, 25000), mpor_days: clamp(s.mpor_days, LIMITS.mpor_days, 10),
  }));
  if (!sets.length) sets = DEFAULT_STATE.sets;
  let trades = uniqueNames(list(raw.trades)).slice(0, MAX_TRADES).map((t) => {
    const start = Math.round(clamp(t.start, [0, 9], 0));
    return {
      id: t.id.slice(0, 20), pay_fixed: t.pay_fixed !== false, start,
      netting_set: sets.some((s) => s.id === t.netting_set) ? t.netting_set : sets[0].id,
      notional: clamp(t.notional, LIMITS.notional, 10e6),
      end: Math.max(Math.round(clamp(t.end, [1, 10], 5)), start + 1),
      fixed_rate: clamp(t.fixed_rate, LIMITS.fixed_rate, null),
    };
  });
  if (!trades.length) {
    trades = DEFAULT_STATE.trades.map((t) => (
      sets.some((s) => s.id === t.netting_set) ? t : { ...t, netting_set: sets[0].id }));
  }
  const quotes = DEFAULT_QUOTES.map((q, i) => ({
    ...q, vol_bp: clamp(list(raw.quotes)[i]?.vol_bp, LIMITS.vol_bp, q.vol_bp),
  }));
  return { view: VIEWS.includes(raw.view) ? raw.view : "swap", limit: clamp(raw.limit, LIMIT_RANGE, null), params,
           calibrate: !!raw.calibrate, quotes, sets, trades };
}

// The inputs live after the # in the link, which browsers never send to a server.
export const toHash = (s) => `#s=${encodeURIComponent(JSON.stringify(s))}`;
export function fromHash(hash) {
  if (!hash.startsWith("#s=")) return null;
  try { return cleanState(JSON.parse(decodeURIComponent(hash.slice(3)))); } catch { return null; }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const num = (v, d = 2) => String(+v.toFixed(d));

/** The single swap inputs that differ from the base case: [label, text shown]. */
export function differences(s) {
  const p = s.params;
  const updown = (v, unit) => `${v > 0 ? "up" : "down"} ${num(Math.abs(v))}${unit}`;
  const all = [
    [p.pay_fixed === DEFAULTS.pay_fixed, "receive fixed"],
    [p.notional === DEFAULTS.notional, `$${num(p.notional / 1e6, 3)}mm`],
    [p.maturity === DEFAULTS.maturity, `${p.maturity} years`],
    [p.fixed_rate === null, `fixed ${num((p.fixed_rate ?? 0) * 100, 3)}%`],
    [!p.vol_change, `volatility ${updown(p.vol_change * 100, "%")}`],
    [!p.rate_shift, `rates ${updown(p.rate_shift * 1e4, "bp")}`],
    [p.cds_spread === DEFAULTS.cds_spread, `CDS ${num(p.cds_spread * 1e4)}bp`],
    [p.lgd === DEFAULTS.lgd, `loss ${num(p.lgd * 100)}%`],
    [!s.calibrate, same(s.quotes, DEFAULT_QUOTES) ? "fitted to swaptions" : "fitted to your swaption quotes"],
    [s.calibrate || p.a === DEFAULTS.a, `mean reversion ${num(p.a * 100)}%`],
    [s.calibrate || p.sigma === DEFAULTS.sigma, `rate volatility ${num(p.sigma * 100, 3)}%`],
    [p.n_paths === DEFAULTS.n_paths, `${p.n_paths} paths`],
    [p.seed === DEFAULTS.seed, `seed ${p.seed}`],
  ];
  return all.filter(([isSame]) => !isSame).map(([, text]) => text);
}
export function runName(s) {
  const text = differences(s).join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) : "Base case";
}

/** What Compare keeps of a run. Small enough to store on the device. */
export function compactRun(s, r) {
  const { ee, pfe95, pfe99, eee, ...figures } = r.single;
  const whole = (a) => a.map(Math.round);
  return { name: runName(s), params: s.params, times: r.times, perYear: r.coupons_per_year, cva: r.cva, fixedRate: r.fixed_rate,
           figures, ee: whole(ee), pfe95: whole(pfe95), pfe99: whole(pfe99) };
}
/** Keep only stored runs this version can draw. */
export function readRuns(text) {
  try {
    const ok = (a, n) => Array.isArray(a) && a.length === n && a.every(Number.isFinite);
    return JSON.parse(text).filter((r) => r && typeof r.name === "string" && r.params && r.figures
      && Number.isFinite(r.figures.ead) && Number.isFinite(r.cva) && Number.isFinite(r.fixedRate) && r.perYear > 0 && Array.isArray(r.times)
      && r.times.length > 1 && [r.times, r.ee, r.pfe95, r.pfe99].every((a) => ok(a, r.times.length)));
  } catch { return []; }
}

/** Results as CSV text: one row per date, one column per series. */
export function toCsv(times, series) {
  const cell = (x) => {
    const v = /^[=+@\-\t]/.test(x) ? `'${x}` : x; // stop spreadsheets running a name as a formula
    return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  };
  const head = ["years", ...series.map((s) => cell(s.name))].join(",");
  return [head, ...times.map((t, i) => [t, ...series.map((s) => s.values[i])].join(","))].join("\n");
}
