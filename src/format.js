const MINUS = "\u2212";
const size = (a) => {
  if (a >= 99.95e6) return `$${(a / 1e6).toFixed(0)}mm`;
  if (a >= 9.995e6) return `$${(a / 1e6).toFixed(1)}mm`;
  if (a >= 999950) return `$${(a / 1e6).toFixed(2)}mm`;
  if (a >= 999.5) return `$${(a / 1e3).toFixed(1)}k`;
  return `$${a.toFixed(0)}`;
};
export const money = (v) => `${v <= -0.5 ? MINUS : ""}${size(Math.abs(v))}`;
/** A change, always signed. Below $50 it is noise at this precision. */
export const delta = (v) => (Math.abs(v) < 50 ? "none" : `${v > 0 ? "+" : MINUS}${size(Math.abs(v))}`);
export const pct = (x, d = 2) => `${(x * 100).toFixed(d).replace("-", MINUS)}%`;
export const signed = (v, unit) => `${v > 0 ? "+" : v < 0 ? MINUS : ""}${+Math.abs(v).toFixed(2)}${unit}`;
export const tick = (v) => {
  if (v === 0) return "$0";
  return v >= 1e6 ? `$${+(v / 1e6).toFixed(2)}mm` : v >= 1e3 ? `$${+(v / 1e3).toFixed(1)}k` : `$${v}`;
};
export const mm = (v) => `$${+(v / 1e6).toFixed(3)}mm`;
