import React, { useEffect, useMemo, useRef, useState } from "react";
import { useReducedMotion } from "../research/lib/utils";

// The reviews chart: one bar per journal, most-reviewed at the top, drawn
// with plain elements in the paper palette (square bars, ink axis, dotted
// value lines, pixel type). Bars are flat until the chart is seen, then
// grow to their values, the lowest row first. Hovering (or tapping) a row
// shades it and shows its count in a framed tip.

const FONT = '16px "PixelNormal"';
const ELLIPSIS = "...";

/** Ticks for a value axis from 0: a "nice" step giving at most 7 steps. */
function niceAxis(max) {
  const raw = Math.max(1, max) / 6;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((s) => s >= raw && s >= 1) || 1;
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  return { top, ticks };
}

/** Names longer than `max` px end in "...", measured in the chart's font. */
function useShortNames(names, max) {
  const [short, setShort] = useState(names);
  useEffect(() => {
    let alive = true;
    const measure = () => {
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.font = FONT;
      const fit = (s) => {
        if (ctx.measureText(s).width <= max) return s;
        let n = s.length;
        while (n > 1 && ctx.measureText(s.slice(0, n) + ELLIPSIS).width > max) n--;
        return s.slice(0, n).trimEnd() + ELLIPSIS;
      };
      if (alive) setShort(names.map(fit));
    };
    if (document.fonts && document.fonts.load) document.fonts.load(FONT).then(measure, measure);
    else measure();
    return () => {
      alive = false;
    };
  }, [names, max]);
  return short;
}

export function ReviewBars({ labels, values, grown, narrow, height }) {
  const reduced = useReducedMotion();
  const box = useRef(null);
  const [tip, setTip] = useState(null); // { row, x, y }
  // top to bottom: the most reviews first; ties keep the order they came in
  const rows = useMemo(() => labels.map((label, i) => ({ label, value: values[i], i })).reverse(), [labels, values]);
  const names = useMemo(() => rows.map((r) => r.label), [rows]);
  const short = useShortNames(names, narrow ? 150 : 300);
  const { top, ticks } = useMemo(() => niceAxis(Math.max(...values)), [values]);
  const best = Math.max(...values);
  const n = rows.length;

  const pick = (e) => {
    const plot = box.current && box.current.querySelector(".rb__plot");
    if (!plot) return;
    const r = plot.getBoundingClientRect();
    const y = e.clientY - r.top;
    const row = Math.floor((y / r.height) * n);
    if (row < 0 || row >= n || e.clientX < r.left - 2 || e.clientX > r.right + 40) {
      setTip(null);
      return;
    }
    const b = box.current.getBoundingClientRect();
    setTip({ row, x: e.clientX - b.left, y: e.clientY - b.top });
  };

  // keep the tip inside the chart
  const tipStyle = (() => {
    if (!tip || !box.current) return null;
    const w = box.current.clientWidth;
    const h = box.current.clientHeight;
    const left = Math.min(tip.x + 16, w - 330);
    const topPx = Math.min(tip.y + 16, h - 80);
    return { left: Math.max(0, left), top: Math.max(0, topPx) };
  })();

  return (
    <div
      ref={box}
      className={`rb${narrow ? " rb--narrow" : ""}${grown ? " is-grown" : ""}${reduced ? " is-still" : ""}`}
      style={{ height, "--rows": n }}
      onPointerMove={pick}
      onPointerDown={pick}
      onPointerLeave={() => setTip(null)}
      role="img"
      aria-label={`Completed reviews by journal: ${rows.map((r) => `${r.label} ${r.value}`).join(", ")}`}
    >
      <div className="rb__names" aria-hidden="true">
        {rows.map((r, k) => (
          <span key={r.label} className="rb__name">
            {short[k]}
          </span>
        ))}
      </div>
      <div className="rb__plot" aria-hidden="true">
        {ticks.map((t) =>
          t === 0 ? null : <i key={`g${t}`} className="rb__grid" style={{ left: `${(t / top) * 100}%` }} />
        )}
        {rows.map((r, k) => (
          <div key={r.label} className={`rb__row${tip && tip.row === k ? " is-hover" : ""}`}>
            <span
              className={`rb__bar${r.value === best ? " is-best" : ""}`}
              style={{ "--w": `${(r.value / top) * 100}%`, "--d": `${(n - 1 - k) * 6}ms` }}
            />
            <span className="rb__value">{r.value}</span>
          </div>
        ))}
        <div className="rb__ticks">
          {ticks.map((t) => (
            <span key={`t${t}`} className="rb__tick" style={{ left: `${(t / top) * 100}%` }}>
              {t}
            </span>
          ))}
        </div>
      </div>
      {tip && tipStyle && (
        <div className="rb__tip" style={tipStyle} aria-hidden="true">
          <span className="rb__tip-name">{rows[tip.row].label}</span>
          <span className="rb__tip-row">
            <i className="rb__tip-key" />
            Completed Reviews
            <b>{rows[tip.row].value}</b>
          </span>
        </div>
      )}
    </div>
  );
}
