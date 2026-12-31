import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReducedMotion } from "../lib/utils";
import { useInViewOnce } from "../lib/motion";

// Block lettering in the manner of an "ANSI Shadow" text banner: every
// pixel of the site's own pixel font becomes a solid block, and a double
// outline of the same letters, offset one block down and right, shows
// wherever the blocks don't cover it.
const FONT = '16px "PixelHead2"';
const FACE = "PixelHead2";

/** Whether the title face has been fetched already (index.js asks for it at start-up). */
function faceLoaded() {
  try {
    for (const face of document.fonts) {
      if (face.status === "loaded" && face.family.replace(/["']/g, "") === FACE) return true;
    }
  } catch (e) {
    // no font loading API: the effect below goes ahead without waiting
  }
  return false;
}
const BASELINE = 12; // in the 16px raster; capitals sit on rows 3-11
const CAP_TOP = BASELINE - 9;
const CAP_ROWS = 9;
const LINE_GAP = 3; // blocks between lines

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const css = ([r, g, b]) => `rgb(${r},${g},${b})`;

// Colours: block gradients top -> bottom of each line (plain letters and
// the accent word), the double outline, the colour blocks warm toward
// under the pointer, and the seam shade drawn between big blocks.
export const DARK_TITLE = {
  plain: ["#aee6bd", "#f1fff4"],
  accent: ["#3cc85c", "#a6ffbd"],
  outline: "#33decd",
  hover: "#ffffff",
  seam: ["#000000", 0.28],
};

/** One line of text as a grid of font pixels, plus which columns are the accent word. */
function rasterize(text, accent) {
  const probe = document.createElement("canvas").getContext("2d");
  probe.font = FONT;
  const w = Math.ceil(probe.measureText(text).width) + 2;
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = 16;
  const g = cv.getContext("2d");
  g.font = FONT;
  g.fillStyle = "#fff";
  g.fillText(text, 0, BASELINE);
  const data = g.getImageData(0, 0, w, 16).data;
  const bits = new Uint8Array(w * CAP_ROWS);
  let width = 0;
  for (let y = 0; y < CAP_ROWS; y++) {
    for (let x = 0; x < w; x++) {
      if (data[((CAP_TOP + y) * w + x) * 4 + 3] > 127) {
        bits[y * w + x] = 1;
        width = Math.max(width, x + 1);
      }
    }
  }
  const marked = new Uint8Array(w);
  if (accent && text.includes(accent)) {
    const from = probe.measureText(text.slice(0, text.indexOf(accent))).width;
    const to = from + probe.measureText(accent).width;
    for (let x = Math.floor(from); x < Math.min(w, Math.ceil(to)); x++) marked[x] = 1;
  }
  return { w, width, bits, marked };
}

/**
 * Chebyshev distance to the outside of a mask, in device pixels (two-pass
 * chamfer). Lines drawn at two fixed depths give the double outline, with
 * square corners like box-drawing characters.
 */
function depthMap(mask, W, H) {
  const INF = 1e4;
  const d = new Uint16Array(W * H);
  for (let i = 0; i < W * H; i++) d[i] = mask[i] ? INF : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : d[y * W + x]);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1, at(x + 1, y - 1) + 1);
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      if (!d[i]) continue;
      d[i] = Math.min(d[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1, at(x - 1, y + 1) + 1);
    }
  }
  return d;
}

/**
 * Title lettering drawn on a canvas. `lines` are the preferred lines;
 * the block size is the largest that fits the width, capped by the CSS
 * custom property --title-cell (whole CSS px), and with --title-join: 1
 * the lines run together when that still fits. The pointer brightens the
 * blocks around it, and on first view the title builds in: columns of
 * blocks drop into place from left to right.
 * `later` marks a title further down its page: it is laid out just after
 * the page's first paint instead of before it.
 */
export function AsciiTitle({ lines, accent, className = "", palette = DARK_TITLE, later = false }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const seen = useInViewOnce(wrap);
  const reduced = useReducedMotion();
  const [fontReady, setFontReady] = useState(faceLoaded);
  const state = useRef({ reveal: 0, pointer: null, blocks: null, paint: null }).current;
  const text = lines.join("\n"); // content key: a new array with the same lines changes nothing

  useEffect(() => {
    if (fontReady) return undefined;
    let alive = true;
    const done = () => alive && setFontReady(true);
    if (document.fonts && document.fonts.load) document.fonts.load(FONT).then(done, done);
    else done();
    return () => {
      alive = false;
    };
  }, [fontReady]);

  // layout + static layers. With the face in hand this runs before the
  // title's first paint, so the canvas has its real size from the start:
  // an unsized canvas is 300x150, and the text under it would jump once
  // the title was laid out a frame later. Titles off the first screen
  // (`later`) do wait, two frames, so they don't hold that paint back.
  useLayoutEffect(() => {
    const el = wrap.current;
    const cv = canvas.current;
    if (!fontReady || !el || !cv) return undefined;
    const ctx = cv.getContext("2d");
    const PLAIN = palette.plain.map(hex);
    const ACCENT = palette.accent.map(hex);
    const OUTLINE = hex(palette.outline);
    const HOVER = hex(palette.hover);
    const SEAM = hex(palette.seam[0]);
    const SEAM_AMOUNT = palette.seam[1];
    const preferred = text.split("\n");
    const cache = new Map();
    const raster = (t) => {
      if (!cache.has(t)) cache.set(t, rasterize(t, accent));
      return cache.get(t);
    };
    const probe = document.createElement("canvas").getContext("2d");
    probe.font = FONT;
    const measure = (t) => Math.ceil(probe.measureText(t).width) + 1; // +1: the outline column

    // Greedy word wrap into lines no wider than `cap` font pixels.
    const wrapWords = (cap) => {
      const out = [];
      preferred
        .join(" ")
        .split(/\s+/)
        .forEach((w) => {
          const line = out.length ? `${out[out.length - 1]} ${w}` : w;
          if (out.length && measure(line) <= cap) out[out.length - 1] = line;
          else out.push(w);
        });
      return out;
    };

    const choose = (avail, maxCell, minCell, join) => {
      const fit = (set) => Math.min(maxCell, Math.floor(avail / Math.max(...set.map(measure))));
      if (join) {
        const one = [preferred.join(" ")];
        if (fit(one) >= minCell) return { set: one, cell: fit(one) };
      }
      if (fit(preferred) >= minCell) return { set: preferred, cell: fit(preferred) };
      // too narrow for the given lines: wrap words onto more lines instead
      for (let c = maxCell; c >= minCell; c--) {
        const set = wrapWords(Math.floor(avail / c));
        if (fit(set) >= c) return { set, cell: c };
      }
      // a word too long even at the smallest cell: size to the longest
      // word, then still wrap the others greedily at that size
      const words = preferred.join(" ").split(/\s+/);
      const cell = Math.max(1, Math.min(maxCell, Math.floor(avail / Math.max(...words.map(measure)))));
      return { set: wrapWords(Math.floor(avail / cell)), cell };
    };

    const layout = () => {
      const avail = el.clientWidth;
      const style = getComputedStyle(el);
      const maxCell = parseInt(style.getPropertyValue("--title-cell"), 10) || 4;
      const minCell = Math.min(maxCell, parseInt(style.getPropertyValue("--title-min"), 10) || 2);
      const join = style.getPropertyValue("--title-join").trim() === "1";
      const picked = choose(avail, maxCell, minCell, join);
      const set = picked.set.map(raster);
      const cell = picked.cell;
      const widest = Math.max(...set.map((r) => r.width)) + 1;

      const dpr = window.devicePixelRatio || 1;
      const cols = widest;
      const rows = set.length * CAP_ROWS + (set.length - 1) * LINE_GAP + 1;
      const C = cell * dpr;
      const W = Math.round(cols * C);
      const H = Math.round(rows * C);
      cv.width = W;
      cv.height = H;
      cv.style.width = `${cols * cell}px`;
      cv.style.height = `${rows * cell}px`;

      // blocks, and the same letters one block down and right
      const edge = (n) => Math.round(n * C);
      const blocks = [];
      const inBlocks = new Uint8Array(W * H);
      const shifted = new Uint8Array(W * H);
      set.forEach((r, li) => {
        const top = li * (CAP_ROWS + LINE_GAP);
        for (let y = 0; y < CAP_ROWS; y++) {
          const t = y / (CAP_ROWS - 1);
          for (let x = 0; x < r.width; x++) {
            if (!r.bits[y * r.w + x]) continue;
            const [a, b] = r.marked[x] ? ACCENT : PLAIN;
            const x0 = edge(x);
            const x1 = edge(x + 1);
            const y0 = edge(top + y);
            const y1 = edge(top + y + 1);
            blocks.push({
              cx: x + 0.5,
              cy: top + y + 0.5,
              nx: (x + 0.5) / cols,
              x0,
              y0,
              w: x1 - x0,
              h: y1 - y0,
              rgb: mix(a, b, t),
            });
            for (let py = y0; py < y1; py++) inBlocks.fill(1, py * W + x0, py * W + x1);
            const sx0 = edge(x + 1);
            const sx1 = Math.min(W, edge(x + 2));
            for (let py = edge(top + y + 1); py < Math.min(H, edge(top + y + 2)); py++) shifted.fill(1, py * W + sx0, py * W + sx1);
          }
        }
      });

      // double outline of the shifted letters, where the blocks leave it bare
      const depth = depthMap(shifted, W, H);
      const outer = Math.max(1, Math.floor(C * 0.22));
      const inner = outer + Math.max(2, Math.round(C * 0.36));
      const thick = Math.max(1, Math.round(dpr * 0.8));
      const layer = document.createElement("canvas");
      layer.width = W;
      layer.height = H;
      const lg = layer.getContext("2d");
      const img = lg.createImageData(W, H);
      for (let i = 0; i < W * H; i++) {
        const dd = depth[i];
        if (!dd || inBlocks[i]) continue;
        const onOuter = dd >= outer && dd < outer + thick;
        const onInner = inner < C && dd >= inner && dd < inner + thick;
        if (!onOuter && !onInner) continue;
        img.data[i * 4] = OUTLINE[0];
        img.data[i * 4 + 1] = OUTLINE[1];
        img.data[i * 4 + 2] = OUTLINE[2];
        img.data[i * 4 + 3] = 255;
      }
      lg.putImageData(img, 0, 0);

      const seam = C >= 6 ? Math.max(1, Math.round(dpr)) : 0;
      Object.assign(state, { cell, W, H, C, blocks, layer, seam, pointer: null });
      paint();
    };

    const paint = () => {
      if (!state.blocks) return;
      const { W, H, C, blocks, layer, reveal, pointer, cell } = state;
      ctx.clearRect(0, 0, W, H);
      // A column lands between reveal = nx / 2 and nx / 2 + 1/2; the
      // outline follows the columns that have landed.
      const landed = Math.max(0, Math.min(1, (reveal - 0.5) / 0.5));
      if (landed >= 1) ctx.drawImage(layer, 0, 0);
      else if (landed > 0) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, Math.round(landed * W), H);
        ctx.clip();
        ctx.drawImage(layer, 0, 0);
        ctx.restore();
      }
      const R = 70 / cell; // brightening radius, in blocks
      // big blocks show their grid, like block characters in a terminal
      const seam = state.seam;
      blocks.forEach((b) => {
        // each column falls three blocks into place, easing out, in whole pixels
        const t = Math.min(1, Math.max(0, (reveal - b.nx * 0.5) / 0.5));
        if (t <= 0) return;
        const dy = -Math.round(Math.pow(1 - t, 3) * 3 * C);
        let rgb = b.rgb;
        if (pointer) {
          const d = Math.hypot(b.cx - pointer.x, b.cy - pointer.y);
          if (d < R) rgb = mix(rgb, HOVER, 1 - d / R);
        }
        ctx.fillStyle = css(rgb);
        ctx.fillRect(b.x0, b.y0 + dy, b.w, b.h);
        if (seam) {
          ctx.fillStyle = css(mix(rgb, SEAM, SEAM_AMOUNT));
          ctx.fillRect(b.x0, b.y0 + dy + b.h - seam, b.w, seam);
          ctx.fillRect(b.x0 + b.w - seam, b.y0 + dy, seam, b.h - seam);
        }
      });
    };
    state.paint = paint;

    let first = 0;
    if (later) {
      first = requestAnimationFrame(() => {
        first = requestAnimationFrame(() => {
          first = 0;
          layout();
        });
      });
    } else {
      layout();
    }
    // Relayout only when the width changes (the title sets its own height),
    // and on the next frame, so a resize never loops back into itself.
    let lastWidth = el.clientWidth;
    let pending = 0;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === lastWidth || pending) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        lastWidth = el.clientWidth;
        layout();
      });
    });
    ro.observe(el);

    // the pointer lights up the blocks around it
    let raf = 0;
    const onMove = (e) => {
      if (!state.blocks) return;
      const r = cv.getBoundingClientRect();
      const pad = 70;
      const inside = e.clientX > r.left - pad && e.clientX < r.right + pad && e.clientY > r.top - pad && e.clientY < r.bottom + pad;
      const next = inside ? { x: (e.clientX - r.left) / state.cell, y: (e.clientY - r.top) / state.cell } : null;
      if (!next && !state.pointer) return;
      state.pointer = next;
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          paint();
        });
      }
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    return () => {
      ro.disconnect();
      cancelAnimationFrame(first);
      cancelAnimationFrame(pending);
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
    };
  }, [fontReady, text, accent, palette, state, later]);

  // build-in: the columns drop in, on every animation frame
  useEffect(() => {
    if (!fontReady || !seen || !state.paint) return undefined;
    if (reduced) {
      state.reveal = 1;
      state.paint();
      return undefined;
    }
    const t0 = performance.now();
    let raf = 0;
    const frame = () => {
      state.reveal = Math.min(1, (performance.now() - t0) / 700);
      state.paint();
      if (state.reveal < 1) raf = requestAnimationFrame(frame);
    };
    frame();
    return () => cancelAnimationFrame(raf);
  }, [fontReady, seen, reduced, state]);

  return (
    <span className={`rs-atitle ${className}`} ref={wrap} aria-hidden="true">
      <canvas ref={canvas} />
    </span>
  );
}
