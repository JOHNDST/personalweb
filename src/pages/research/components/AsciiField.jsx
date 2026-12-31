import React, { useEffect, useRef } from "react";
import { fbm, useReducedMotion } from "../lib/utils";
import { deckState } from "../lib/deck";

// An interactive ASCII field behind the whole page, after the one on
// ascii-motion.com: every cell of a character grid shows a density from
// slow, drifting noise as one of " .:+*#@", and the pointer adds to it.
const CELL = 16; // CSS px per character cell
const CHARS = [" ", ".", ":", "+", "*", "#", "@"];
const LEVELS = 24; // colour steps baked into the glyph atlas
// density 0 -> 1: near-invisible dots, dim green, green, phosphor
export const DARK_FIELD = ["#0f1a13", "#1a2b20", "#2f8f55", "#7dff9a"];
const rgbOf = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

const NOISE = 0.06; // noise scale per cell
const CONTRAST = 0.62; // caps the idle field, so the pointer stands out
const DRIFT = 0.25; // noise units per second: the field flows
const PARALLAX = 0.25; // share of a slide move / scroll the field follows

const TRAIL_LENGTH = 50;
const TRAIL_DECAY = 0.08; // per frame
const TRAIL_INTENSITY = 0.75;
const TRAIL_SPEED = 5; // faster strokes leave brighter trails
const RADIUS = 100; // px of influence around each trail point
const RIPPLE_SPEED = 450; // px/s
const RIPPLE_LIFE = 700; // ms
const RIPPLE_WIDTH = 50; // px
const RIPPLE_INTENSITY = 1.2;
const FEATHER = 36; // px of fade around masked text
const REPAINT_EVERY = 90; // frames between full repaints of the canvas
// Text that keeps a clear margin in the field (the boxes of the text
// itself, not the columns they sit in).
const MASKED = [
  ".rs-head__kicker",
  ".rs-atitle",
  ".rs-head__side",
  ".rs-slide__desc",
  ".rs-note",
  ".rs-shelf",
  ".rs-eof__inner",
].join(",");

function colorAt(t, stops) {
  const seg = t < 1 / 3 ? 0 : t < 2 / 3 ? 1 : 2;
  const f = Math.min(1, (t - seg / 3) * 3);
  const a = stops[seg];
  const b = stops[seg + 1];
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * f)).join(",")})`;
}

/** Glyphs pre-drawn in every colour step, so a frame is only drawImage calls. */
function buildAtlas(dpr, stops) {
  const cw = Math.round(CELL * dpr);
  const cv = document.createElement("canvas");
  cv.width = cw * LEVELS;
  cv.height = cw * CHARS.length;
  const g = cv.getContext("2d");
  g.font = `${16 * dpr}px "PixelMono", monospace`;
  g.textBaseline = "alphabetic";
  CHARS.forEach((ch, ci) => {
    for (let l = 0; l < LEVELS; l++) {
      g.fillStyle = colorAt(l / (LEVELS - 1), stops);
      g.fillText(ch, l * cw + Math.round(4 * dpr), ci * cw + Math.round(12 * dpr));
    }
  });
  return { cv, cw };
}

/**
 * The field: the pointer leaves a fading trail that raises the density
 * around it (faster strokes more), a press sends out a ripple, text keeps
 * a clear margin, and slide changes or scrolling
 * slide the field along a little (parallax). About 30 frames a second.
 *
 * `scope="page"` (Research) covers the viewport behind everything;
 * `scope="parent"` fills its positioned parent instead (a page header),
 * follows it as the page scrolls and only animates while it's on screen.
 * `stops` are the four colours from empty to full, `mask` the text that
 * keeps a clear margin, `contrast` how strong the idle field is, and
 * `parallax` the share of a scroll or slide move the field follows (0
 * holds it still while the page moves over it). `calm` draws only every
 * fourth frame while the pointer rests and the page is not scrolling, for
 * a field that sits behind whole pages.
 */
export function AsciiField({
  stops = DARK_FIELD,
  mask: maskSelector = MASKED,
  scope = "page",
  contrast = CONTRAST,
  parallax = PARALLAX,
  calm = false,
  className = "rs-field",
}) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const reduced = useReducedMotion();
  const stopKey = stops.join(",");

  useEffect(() => {
    const el = wrap.current;
    const cv = canvas.current;
    if (!el || !cv) return undefined;
    const ctx = cv.getContext("2d");
    const STOPS = stopKey.split(",").map(rgbOf);
    const inParent = scope === "parent";
    let visible = !inParent;
    let atlas = null;
    let atlasDpr = 0;
    let cols = 0;
    let rows = 0;
    let cw = CELL;
    let trail = new Float32Array(0);
    let mask = new Float32Array(0);
    let ripple = new Float32Array(0);
    // what each cell shows on the canvas right now (0: nothing), so a frame
    // only repaints the cells that changed
    let shown = new Uint8Array(0);
    let repaint = true;
    let drawn = 0;
    // the boxes the mask was last built from
    const boxes = [];
    let boxCount = -1;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      let height = el.clientHeight;
      // A fixed field is as tall as the viewport, except while a route
      // transition transforms the page: the page is then its containing
      // block, and the field would grow to the height of the whole page (a
      // canvas of well over 100 MB on a phone). Only a viewport of it can
      // ever show, so the grid stays as it is, or starts at that size.
      if (!inParent && height > Math.max(window.innerHeight, window.screen ? window.screen.height : 0)) {
        if (atlas) return;
        height = window.innerHeight;
      }
      const nextCols = Math.ceil(el.clientWidth / CELL);
      const nextRows = Math.ceil(height / CELL);
      if (atlas && nextCols === cols && nextRows === rows && dpr === atlasDpr) return;
      atlas = buildAtlas(dpr, STOPS);
      atlasDpr = dpr;
      cw = atlas.cw;
      cols = nextCols;
      rows = nextRows;
      cv.width = cols * cw;
      cv.height = rows * cw;
      cv.style.width = `${cols * CELL}px`;
      cv.style.height = `${rows * CELL}px`;
      trail = new Float32Array(cols * rows);
      mask = new Float32Array(cols * rows);
      ripple = new Float32Array(cols * rows);
      shown = new Uint8Array(cols * rows);
      repaint = true;
      boxCount = -1;
    };

    // pointer state
    const points = []; // trail points { x, y, v }
    const ripples = []; // { x, y, vx, vy, t0 }
    let last = null; // last pointer sample
    let lastMoveAt = -1e9;
    let activity = 0; // 0..1, fades in while the pointer moves

    const onMove = (e) => {
      const now = performance.now();
      const x = e.clientX;
      const y = e.clientY;
      let vx = 0;
      let vy = 0;
      if (last) {
        const dt = Math.max(now - last.t, 1) / 1000;
        vx = (x - last.x) / dt;
        vy = (y - last.y) / dt;
      }
      const v = TRAIL_INTENSITY * (1 + Math.min(1, (Math.hypot(vx, vy) / 1000) * TRAIL_SPEED));
      if (last) {
        // fill in long jumps so the trail stays continuous
        const dx = x - last.x;
        const dy = y - last.y;
        const dist = Math.hypot(dx, dy);
        const stepLen = RADIUS * 0.5;
        const n = Math.ceil(dist / stepLen);
        for (let i = 1; i < n; i++) points.push({ x: last.x + (dx * i) / n, y: last.y + (dy * i) / n, v: v * (0.8 + (0.2 * i) / n) });
      }
      points.push({ x, y, v });
      if (points.length > TRAIL_LENGTH) points.splice(0, points.length - TRAIL_LENGTH);
      last = { x, y, t: now, vx, vy };
      lastMoveAt = now;
    };
    const onLeave = (e) => {
      if (!e.relatedTarget) last = null;
    };
    const onDown = (e) => {
      ripples.push({ x: e.clientX, y: e.clientY, vx: (last ? last.vx : 0) * 0.1, vy: (last ? last.vy : 0) * 0.1, t0: performance.now() });
    };

    // parallax offset, in px of noise space
    let shift = 0;
    let scrollBase = window.scrollY;
    let frames = 0;
    let lastScroll = window.scrollY;

    const frame = (now) => {
      if (calm) {
        const quiet = now - lastMoveAt > 900 && !points.length && !ripples.length && window.scrollY === lastScroll;
        lastScroll = window.scrollY;
        if (quiet && frames++ % 4 !== 0) return;
      }
      // pointer activity fades in over 300 ms, and out once it rests 500 ms
      const moving = now - lastMoveAt < 500;
      activity = Math.max(0, Math.min(1, activity + (moving ? 1 : -1) * (1000 / 30 / 300)));
      for (let i = points.length - 1; i >= 0; i--) {
        points[i].v *= 1 - TRAIL_DECAY;
        if (points[i].v < 0.01) points.splice(i, 1);
      }
      for (let i = ripples.length - 1; i >= 0; i--) if (now - ripples[i].t0 > RIPPLE_LIFE) ripples.splice(i, 1);

      // slides and scroll carry the field along, more gently than the page
      if (!inParent) {
        const target = deckState.active ? deckState.index * el.clientHeight * parallax : (window.scrollY - scrollBase) * parallax;
        shift += (target - shift) * 0.12;
      }
      // where the field's top-left sits in the viewport (pointer, ripples
      // and masks are all in viewport coordinates)
      const box = inParent ? el.getBoundingClientRect() : { left: 0, top: 0 };
      const ox = box.left;
      const oy0 = box.top;

      // clear margins around marked text on screen; the mask is only built
      // again when one of those boxes has moved
      let n = 0;
      let moved = false;
      document.querySelectorAll(maskSelector).forEach((m) => {
        const vr = m.getBoundingClientRect();
        const left = vr.left - ox;
        const right = vr.right - ox;
        const top = vr.top - oy0;
        const bottom = vr.bottom - oy0;
        if (bottom < -FEATHER || top > rows * CELL + FEATHER || vr.width === 0) return;
        if (boxes[n] !== left || boxes[n + 1] !== right || boxes[n + 2] !== top || boxes[n + 3] !== bottom) {
          boxes[n] = left;
          boxes[n + 1] = right;
          boxes[n + 2] = top;
          boxes[n + 3] = bottom;
          moved = true;
        }
        n += 4;
      });
      if (moved || n !== boxCount) {
        boxCount = n;
        mask.fill(0);
        const pad = 10;
        for (let b = 0; b < n; b += 4) {
          const left = boxes[b];
          const right = boxes[b + 1];
          const top = boxes[b + 2];
          const bottom = boxes[b + 3];
          const i0 = Math.max(0, Math.floor((left - pad - FEATHER) / CELL));
          const i1 = Math.min(cols - 1, Math.floor((right + pad + FEATHER) / CELL));
          const j0 = Math.max(0, Math.floor((top - pad - FEATHER) / CELL));
          const j1 = Math.min(rows - 1, Math.floor((bottom + pad + FEATHER) / CELL));
          for (let j = j0; j <= j1; j++) {
            const cy = j * CELL + CELL / 2;
            const dy = Math.max(top - pad - cy, 0, cy - (bottom + pad));
            for (let i = i0; i <= i1; i++) {
              const cx = i * CELL + CELL / 2;
              const dx = Math.max(left - pad - cx, 0, cx - (right + pad));
              const d = Math.hypot(dx, dy);
              const k = d <= 0 ? 1 : d >= FEATHER ? 0 : 1 - d / FEATHER;
              const idx = j * cols + i;
              if (k > mask[idx]) mask[idx] = k;
            }
          }
        }
      }

      // pointer trail: the strongest nearby point wins
      trail.fill(0);
      if (activity > 0) {
        const rc = Math.ceil(RADIUS / CELL);
        points.forEach((p) => {
          const px = p.x - ox;
          const py = p.y - oy0;
          const pi = Math.floor(px / CELL);
          const pj = Math.floor(py / CELL);
          for (let j = Math.max(0, pj - rc); j <= Math.min(rows - 1, pj + rc); j++) {
            for (let i = Math.max(0, pi - rc); i <= Math.min(cols - 1, pi + rc); i++) {
              const d = Math.hypot(i * CELL + CELL / 2 - px, j * CELL + CELL / 2 - py);
              if (d >= RADIUS) continue;
              const val = (1 - d / RADIUS) * p.v;
              const idx = j * cols + i;
              if (val > trail[idx]) trail[idx] = val;
            }
          }
        });
      }

      // ripples: rings that travel out from a press
      ripple.fill(0);
      ripples.forEach((rp) => {
        const age = (now - rp.t0) / 1000;
        const life = (now - rp.t0) / RIPPLE_LIFE;
        const cx = rp.x + rp.vx * age - ox;
        const cy = rp.y + rp.vy * age - oy0;
        const rad = age * RIPPLE_SPEED;
        const reach = Math.ceil((rad + RIPPLE_WIDTH) / CELL);
        const pi = Math.floor(cx / CELL);
        const pj = Math.floor(cy / CELL);
        for (let j = Math.max(0, pj - reach); j <= Math.min(rows - 1, pj + reach); j++) {
          for (let i = Math.max(0, pi - reach); i <= Math.min(cols - 1, pi + reach); i++) {
            const off = Math.abs(Math.hypot(i * CELL + CELL / 2 - cx, j * CELL + CELL / 2 - cy) - rad);
            if (off < RIPPLE_WIDTH) ripple[j * cols + i] += (1 - life) * (1 - off / RIPPLE_WIDTH);
          }
        }
      });

      // compose and draw. Every cell is its own square of the canvas, so
      // only those whose glyph or colour step changed since the last frame
      // are painted again; the whole field is painted afresh now and then,
      // in case the browser dropped the canvas while the tab was away.
      if (++drawn % REPAINT_EVERY === 0) repaint = true;
      if (repaint) {
        repaint = false;
        ctx.clearRect(0, 0, cv.width, cv.height);
        shown.fill(0);
      }
      const t = (now / 1000) * DRIFT;
      const oy = shift / CELL;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const idx = j * cols + i;
          const base = (1 - fbm(i * NOISE + t, (j + oy) * NOISE - t * 0.6, 2, 11)) * contrast;
          let v = Math.min(1, base + trail[idx] * TRAIL_INTENSITY * activity) * (1 - mask[idx]);
          v = Math.min(1, v + ripple[idx] * RIPPLE_INTENSITY);
          let ci = 0;
          let li = 0;
          let code = 0;
          if (v >= 0.05) {
            ci = Math.max(1, Math.min(CHARS.length - 1, Math.floor(v * (CHARS.length - 1))));
            li = Math.min(LEVELS - 1, Math.floor(v * LEVELS));
            code = ci * LEVELS + li + 1;
          }
          if (code === shown[idx]) continue;
          shown[idx] = code;
          ctx.clearRect(i * cw, j * cw, cw, cw);
          if (code) ctx.drawImage(atlas.cv, li * cw, ci * cw, cw, cw, i * cw, j * cw, cw, cw);
        }
      }
    };

    let raf = 0;
    let prev = 0;
    let started = false;
    const loop = (now) => {
      raf = 0;
      if (!visible) return; // resumes when it scrolls back into view
      raf = requestAnimationFrame(loop);
      if (now - prev < 1000 / 30 - 2) return;
      if (now - prev > 1000) repaint = true; // back from a hidden tab
      prev = now;
      frame(now);
    };
    const run = () => {
      if (started && !reduced && visible && !raf) raf = requestAnimationFrame(loop);
    };

    const start = () => {
      resize();
      started = true;
      if (reduced) {
        frame(performance.now());
        return;
      }
      run();
    };

    // a header field only animates while some of it is on screen
    let io = null;
    if (inParent && typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
        run();
      });
      io.observe(el);
    } else {
      visible = true;
    }
    // the glyphs need the pixel mono face before the atlas is baked
    let alive = true;
    const fontLoad = document.fonts && document.fonts.load ? document.fonts.load('16px "PixelMono"') : Promise.resolve();
    fontLoad.then(
      () => alive && start(),
      () => alive && start()
    );

    const ro = new ResizeObserver(() => {
      if (!atlas) return;
      resize();
      if (reduced) frame(performance.now());
    });
    ro.observe(el);
    if (!reduced) {
      window.addEventListener("pointermove", onMove, { passive: true });
      window.addEventListener("pointerdown", onDown, { passive: true });
      document.addEventListener("pointerout", onLeave);
    }

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      if (io) io.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      document.removeEventListener("pointerout", onLeave);
    };
  }, [reduced, stopKey, maskSelector, scope, contrast, parallax, calm]);

  return (
    <div className={className} ref={wrap} aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}
