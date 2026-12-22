export const money = (x) => {
  const a = Math.abs(x);
  const sign = x < 0 && a >= 0.5 ? "-" : "";
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(2)}mm`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}k`;
  return `${sign}$${a.toFixed(0)}`;
};
export const pct = (x, d = 2) => `${(x * 100).toFixed(d)}%`;
export const axisMoney = (x) => (Math.abs(x) >= 1e6 ? `${(x / 1e6).toFixed(1)}m` : `${(x / 1e3).toFixed(0)}k`);

// Turn parallel arrays into Recharts rows: [{t, a, b, ...}]
export const rows = (times, series) =>
  times.map((t, i) => {
    const r = { t };
    for (const [k, v] of Object.entries(series)) r[k] = v[i];
    return r;
  });
