export const money = (x) => {
  const a = Math.abs(x);
  const sign = x < 0 && a >= 0.5 ? "-" : "";
  if (a >= 999950) return `${sign}$${(a / 1e6).toFixed(2)}mm`;
  if (a >= 1e3) return `${sign}$${(a / 1e3).toFixed(1)}k`;
  return `${sign}$${a.toFixed(0)}`;
};
export const compact = (x) => (x >= 1e9 ? `$${+(x / 1e9).toFixed(2)}bn` : `$${+(x / 1e6).toFixed(2)}mm`);
export const pct = (x, d = 2) => `${(x * 100).toFixed(d)}%`;
export const axisMoney = (x) => {
  const a = Math.abs(x);
  const sign = x < 0 ? "-" : "";
  if (a >= 1e6) return `${sign}${+(a / 1e6).toFixed(2)}mm`;
  return a >= 1e3 ? `${sign}${+(a / 1e3).toFixed(1)}k` : `${sign}${a}`;
};
