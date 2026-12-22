// Turns the engine's exposure arrays into the ledger: points, coupon rows, scale and limit checks.
// No React here, so it can be tested with node.

/**
 * Points to draw, in time order. The engine values a coupon date after the payment, so the
 * value just before it is the last simulated date before the coupon (about two weeks earlier).
 * Both are placed on the coupon date, which makes the step real.
 */
export function profilePoints(times, p, perYear) {
  const every = Math.round((times.length - 1) / times[times.length - 1] / perYear);
  const at = (j) => ({ ee: p.ee[j], pfe95: p.pfe95[j], pfe99: p.pfe99[j] });
  const out = [];
  times.forEach((year, j) => {
    const coupon = j > 0 && j % every === 0 ? j / every : null;
    if (coupon) out.push({ year, coupon, when: "before", ...at(j - 1) });
    out.push({ year, coupon, when: coupon ? "after" : "between", ...at(j) });
  });
  return out;
}

/** One row per coupon, showing the value just before it is paid. */
export const couponRows = (points) => points.filter((x) => x.when === "before");

/** A round scale that fits `peak`, with at most four ticks. */
export function scale(peak) {
  const max = Math.max(peak, 1) * 1.05;
  const mag = 10 ** Math.floor(Math.log10(max / 3));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => max / s < 4);
  const ticks = [];
  for (let k = 0; k * step <= max; k += 1) ticks.push(k * step);
  return { max, ticks };
}

const xy = (points, key, max, span) => points.map((p) => [p[key] / max, p.year / span]);

/** SVG path in a 1000 by 1000 box: exposure across, time down. */
export const linePath = (points, key, max, span) =>
  `M${xy(points, key, max, span).map(([x, y]) => `${(x * 1000).toFixed(1)} ${(y * 1000).toFixed(1)}`).join("L")}`;

/** CSS clip shape for the area between `from` and the line. */
export function areaClip(points, key, max, span, from = 0) {
  const base = `${((from / max) * 100).toFixed(2)}%`;
  const end = ((points[points.length - 1].year / span) * 100).toFixed(2);
  const pts = xy(points, key, max, span)
    .map(([x, y]) => `${(Math.max(x, from / max) * 100).toFixed(2)}% ${(y * 100).toFixed(2)}%`);
  return `polygon(${base} 0%,${pts.join(",")},${base} ${end}%)`;
}

/** Where the 1 in 20 case stands against a credit limit, including dates between coupons. */
export function limitCheck(points, limit) {
  const peak = Math.max(...points.map((p) => p.pfe95));
  const first = points.find((p) => p.pfe95 > limit);
  return { peak, gap: peak - limit, over: peak > limit, firstYear: first ? first.year : null,
           coupons: couponRows(points).filter((p) => p.pfe95 > limit).length };
}
