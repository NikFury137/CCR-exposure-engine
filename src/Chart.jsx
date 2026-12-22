import React, { useEffect, useMemo, useRef, useState } from "react";
import { axisMoney, money } from "./format.js";
import { haptic } from "./haptics.js";

const H = 280, TOP = 12, BOTTOM = 28;

function ticks(lo, hi, n = 4) {
  const raw = (hi - lo || 1) / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let k = Math.floor(lo / step); k * step < hi + step * 0.999; k += 1) out.push(+(k * step).toPrecision(12));
  return out;
}

/**
 * Lines over time with a scrubber: drag, or use the arrow keys, to read every series at one date.
 * The values sit above the plot, so a finger never covers them.
 */
export default function Chart({ label, times, series, paths, format = money, axis = axisMoney }) {
  const box = useRef(null);
  const [w, setW] = useState(600);
  const all = paths || series.map((s) => s.values);
  const last = times.length - 1;
  const [i, setI] = useState(() => (paths ? 0 : series[0].values.indexOf(Math.max(...series[0].values))));
  const at = Math.min(Math.max(i, 0), last);

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, e.contentRect.width)));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);

  const { yt, lo, hi } = useMemo(() => {
    let min = Infinity, max = -Infinity;
    for (const v of all) for (const y of v) { if (y < min) min = y; if (y > max) max = y; }
    const yt = ticks(Math.min(0, min), Math.max(0, max));
    return { yt, lo: yt[0], hi: yt[yt.length - 1] };
  }, [all]);

  const left = 10 + 7 * Math.max(...yt.map((v) => axis(v).length));
  const end = times[last];
  const x = (t) => left + (t / end) * (w - left - 8);
  const y = (v) => TOP + ((hi - v) / (hi - lo || 1)) * (H - TOP - BOTTOM);
  const d = (values) => values.map((v, k) => `${k ? "L" : "M"}${x(times[k]).toFixed(1)} ${y(v).toFixed(1)}`).join("");
  const lines = useMemo(() => all.map(d), [all, w, lo, hi]);
  const everyYear = end <= 6 || w > 520 ? 1 : 2;

  const move = (k) => {
    const next = Math.min(Math.max(k, 0), last);
    if (next === at) return;
    if (Math.floor(times[next] + 1e-6) !== Math.floor(times[at] + 1e-6)) haptic("tick"); // one tick per year
    setI(next);
  };
  const point = (e) => {
    const r = box.current.getBoundingClientRect();
    move(Math.round(((e.clientX - r.left - left) / (w - left - 8)) * last));
  };
  const key = (e) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 26, PageDown: -26 }[e.key];
    if (step) move(at + step);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(last);
    else return;
    e.preventDefault();
  };
  const said = paths ? "" : series.map((s) => `${s.name} ${format(s.values[at])}`).join(", ");
  const interactive = paths ? { role: "img", "aria-label": label } : {
    role: "slider", tabIndex: 0, "aria-label": `${label}. Move to read values by date.`,
    "aria-valuemin": 0, "aria-valuemax": last, "aria-valuenow": at,
    "aria-valuetext": `Year ${times[at].toFixed(1)}: ${said}`, onKeyDown: key,
    onPointerDown: point, onPointerMove: point,
  };

  return (
    <div className="chart">
      {!paths && (
        <div className="readout">
          <p className="when">Year <b>{times[at].toFixed(1)}</b></p>
          {series.map((s) => (
            <p key={s.name}><svg width="18" height="8" aria-hidden="true"><line x1="0" x2="18" y1="4" y2="4" stroke={s.color} strokeWidth="3" strokeDasharray={s.dash} /></svg>
              {s.name} <b>{format(s.values[at])}</b></p>
          ))}
        </div>
      )}
      <div ref={box} className="plot" {...interactive}>
        <svg width={w} height={H} aria-hidden="true">
          {yt.map((v) => (
            <g key={v}><line x1={left} x2={w - 8} y1={y(v)} y2={y(v)} className={v === 0 ? "zero" : "grid"} />
              <text x={left - 6} y={y(v) + 4} textAnchor="end">{axis(v)}</text></g>
          ))}
          {Array.from({ length: Math.floor(end / everyYear) + 1 }, (_, k) => k * everyYear).map((t) => (
            <text key={t} x={x(t)} y={H - 8} textAnchor={t === end ? "end" : "middle"}>{t === 0 ? "Today" : `${t}y`}</text>
          ))}
          {lines.map((path, k) => (
            <path key={k} d={path} fill="none" strokeLinejoin="round"
                  stroke={paths ? "var(--c1)" : series[k].color} strokeOpacity={paths ? 0.4 : 1}
                  strokeWidth={paths ? 1 : 2} strokeDasharray={paths ? undefined : series[k].dash} />
          ))}
          {!paths && (
            <g><line x1={x(times[at])} x2={x(times[at])} y1={TOP} y2={H - BOTTOM} className="cursor" />
              {series.map((s) => <circle key={s.name} cx={x(times[at])} cy={y(s.values[at])} r="5" fill={s.color} className="dot" />)}</g>
          )}
        </svg>
      </div>
    </div>
  );
}
