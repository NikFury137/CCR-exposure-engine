import React, { useMemo, useState } from "react";
import { money, tick } from "./format.js";
import { areaClip, couponRows, linePath, profilePoints, scale } from "./profile.js";

/** The profile turned on its side: time runs down, and each rule is a coupon date. */
export default function LedgerProfile({ title, children, times, profile, perYear, limit = null, feedback, actions }) {
  const [picked, setPicked] = useState(null);
  const d = useMemo(() => {
    const points = profilePoints(times, profile, perYear);
    const rows = couponRows(points);
    const peak = Math.max(...profile.pfe99);
    const { max, ticks } = scale(limit !== null && limit < peak * 2 ? Math.max(peak, limit) : peak);
    const span = times[times.length - 1];
    return { points, rows, max, ticks, span,
             avg: areaClip(points, "ee", max, span), bad: areaClip(points, "pfe95", max, span),
             over: limit === null ? null : areaClip(points, "pfe95", max, span, limit),
             l95: linePath(points, "pfe95", max, span), l99: linePath(points, "pfe99", max, span) };
  }, [times, profile, perYear, limit]);

  const count = d.rows.length;
  const peakRow = Math.min(count, Math.max(1, Math.ceil(profile.peak_ee_time * perYear - 1e-6)));
  const on = picked !== null && picked <= count;
  const sel = on ? picked : peakRow;
  const row = d.rows[sel - 1];
  const over = (i) => limit !== null && d.rows[i - 1].pfe95 > limit;
  const pick = (i) => {
    if (i === picked) return;
    setPicked(i);
    if (over(i) !== over(sel)) feedback.fire("cross");
    else if (Math.floor(i / perYear) !== Math.floor(sel / perYear)) feedback.fire("tick");
  };
  const keys = (e) => {
    const to = { ArrowDown: sel + 1, ArrowUp: sel - 1, Home: 1, End: count }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    if (to < 1 || to > count) return;
    pick(to);
    e.currentTarget.querySelector(`[data-row="${to}"]`)?.focus();
  };
  const drag = (e) => {
    if (e.type === "pointermove" && !e.buttons) return;
    if (e.type === "pointerdown") { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* still works inside the rail */ } }
    const r = e.currentTarget.getBoundingClientRect();
    pick(Math.min(count, Math.max(1, Math.ceil(((e.clientY - r.top) / r.height) * count))));
  };
  const show = on ? [row.ee, row.pfe95, row.pfe99] : [profile.peak_ee, profile.peak_pfe95, profile.peak_pfe99];
  const gap = show[1] - limit;

  return (
    <section className="l-area ledger" aria-label="Exposure profile">
      <div className="intro"><h2>{title}</h2><p>{children}</p></div>
      <div className="band">
        <div className="band-head">
          <strong aria-live="polite">{on ? `Year ${row.year.toFixed(1)}, before coupon ${sel} of ${count}` : "Highest point of each line"}</strong>
          {on && <button type="button" className="link" onClick={() => setPicked(null)}>Show peaks</button>}
        </div>
        <div className="band-figs">
          {[["Average", "EE", "avg"], ["1 in 20", "PFE 95%", "bad"], ["1 in 100", "PFE 99%", "bad"]].map(([name, term, cls], i) => (
            <div key={term}><span>{name}</span><span className="term">{term}</span><strong className={cls}>{money(show[i])}</strong></div>
          ))}
        </div>
        {limit !== null && (
          <p className="room">{gap > 0 ? `Over your limit by ${money(gap)}` : `Under your limit by ${money(-gap)}`}{on ? " on this date." : " at the peak."}</p>
        )}
      </div>
      <div className="axis" aria-hidden="true">
        <span style={{ left: "var(--gutter)" }}>Year</span>
        <span className="scale">{d.ticks.map((v, i) => (
          <span className="tk" key={v} style={{ left: `${(v / d.max) * 100}%`,
            transform: i === 0 ? "none" : `translateX(${v / d.max > 0.85 ? -72 : -50}%)` }}>{tick(v)}</span>
        ))}</span>
        <span className="cols3"><span>EE</span><span>PFE 95%</span><span>PFE 99%</span></span>
      </div>
      <div className="rows" role="group" aria-label="Coupon dates. Use the up and down arrow keys to move between them." onKeyDown={keys}>
        {d.rows.map((r) => {
          const isOn = r.coupon === sel;
          return (
            <button type="button" key={r.coupon} data-row={r.coupon} tabIndex={isOn ? 0 : -1} aria-pressed={isOn}
                    className={`row ${r.coupon % perYear === 0 ? "whole" : ""} ${isOn && on ? feedback.cue("tick") : ""}`}
                    aria-label={`Year ${r.year.toFixed(1)}, before coupon ${r.coupon} of ${count}. Average ${money(r.ee)}, 1 in 20 ${money(r.pfe95)}, 1 in 100 ${money(r.pfe99)}${over(r.coupon) ? ". Over the limit" : ""}`}
                    onClick={() => pick(r.coupon)}>
              <span className="yr">{r.year.toFixed(1)} <span className="flag">{over(r.coupon) ? "over" : ""}</span></span>
              <span />
              <span className="nums"><span>{money(r.ee)}</span><span>{money(r.pfe95)}</span><span>{money(r.pfe99)}</span></span>
            </button>
          );
        })}
        <div className="plot" aria-hidden="true">
          {d.ticks.map((v) => <div className="grid" key={v} style={{ left: `${(v / d.max) * 100}%` }} />)}
          <div className="hatch" style={{ clipPath: d.bad }} />
          {limit !== null && limit < d.max && <div className="over" style={{ clipPath: d.over }} />}
          <div className="fill-avg" style={{ clipPath: d.avg }} />
          <svg viewBox="0 0 1000 1000" preserveAspectRatio="none"><path className="l95" d={d.l95} /><path className="l99" d={d.l99} /></svg>
          {limit !== null && limit < d.max && <div className={`limit ${feedback.cue("cross")}`} style={{ left: `${(limit / d.max) * 100}%` }} />}
        </div>
        <div className="rail" aria-hidden="true" onPointerDown={drag} onPointerMove={drag} />
      </div>
      <div className="legend">
        <span><i className="key fill-avg" />Average</span>
        <span><i className="key hatch" />1 in 20</span>
        <span><i className="key dash" />1 in 100</span>
        {limit !== null && <><span><i className="key over" />Over the limit</span><span><i className="key lim" />Your limit</span></>}
        {limit !== null && limit >= d.max && <span className="how">Your limit is past the right edge of this scale.</span>}
        <span className="how">Tap a row, slide along the years, or use the arrow keys. Each row is the last value before that coupon is paid.</span>
        {actions}
      </div>
    </section>
  );
}

/** Two profiles mirrored on one spine of years. */
export function BackToBack({ a, b }) {
  const [A, B] = [a, b].map((r) => profilePoints(r.times, r, r.perYear));
  const last = (pts) => pts[pts.length - 1].year;
  const span = Math.max(last(A), last(B));
  const { max } = scale(Math.max(...a.pfe95, ...b.pfe95));
  const per = Math.max(a.perYear, b.perYear);
  const side = (pts, cls) => (
    <div className={`side ${cls}`}><div className="plot">
      <div className="hatch" style={{ clipPath: areaClip(pts, "pfe95", max, span) }} />
      <div className="fill-avg" style={{ clipPath: areaClip(pts, "ee", max, span) }} />
      <svg viewBox="0 0 1000 1000" preserveAspectRatio="none"><path className="l95" d={linePath(pts, "pfe95", max, span)} /></svg>
    </div></div>
  );
  return (
    <>
      <div className="sides"><strong>{a.name}</strong><strong>{b.name}</strong></div>
      <div className="butter" role="img" aria-label={`Exposure by year for ${a.name} on the left and ${b.name} on the right. The figures are in the Differences table.`}>
        {Array.from({ length: span * per }, (_, i) => <div className="line" key={i}>{((i + 1) / per).toFixed(1)}</div>)}
        {side(A, "a")}{side(B, "b")}
      </div>
      <div className="legend flush"><span><i className="key fill-avg" />Average (EE)</span><span><i className="key hatch" />1 in 20 (PFE 95%)</span></div>
    </>
  );
}

/** A sample of simulated paths, drawn with time running down like the profile. */
export function Paths({ title, times, paths, format }) {
  const flat = paths.flat();
  const lo = Math.min(0, ...flat);
  const hi = Math.max(...flat);
  const span = times[times.length - 1];
  const x = (v) => ((v - lo) / (hi - lo || 1)) * 1000;
  return (
    <figure className="paths">
      <figcaption>{title}</figcaption>
      <div className="ends" aria-hidden="true"><span>{format(lo)}</span><span>{format(hi)}</span></div>
      <div className="paths-box" role="img" aria-label={`${title}, from ${format(lo)} to ${format(hi)}, over ${span} years`}>
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none">
          {lo < 0 && <line className="zero" x1={x(0)} x2={x(0)} y1="0" y2="1000" />}
          {paths.map((p, k) => <path key={k} d={`M${p.map((v, j) => `${x(v).toFixed(1)} ${((times[j] / span) * 1000).toFixed(1)}`).join("L")}`} />)}
        </svg>
        <span className="top-year">Today</span><span className="end-year">Year {span}</span>
      </div>
    </figure>
  );
}
