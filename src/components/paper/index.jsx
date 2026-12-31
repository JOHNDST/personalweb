import React, { useEffect, useRef, useState } from "react";
import { AsciiField } from "../../pages/research/components/AsciiField";
import { AsciiTitle } from "../../pages/research/components/AsciiTitle";
import { DecodeText, useInViewOnce } from "../../pages/research/lib/motion";
import "./paper.css";

// The light ("paper") twin of the Research page's visual system, shared by
// the day-theme pages: white paper, ink, forest green, pixel type, hard
// offset shadows, stepped motion. See paper.css for the tokens.

/** Block-letter titles in ink, with the accent word in green. */
export const LIGHT_TITLE = {
  plain: ["#1f2018", "#3d3f34"],
  accent: ["#235d19", "#4a8f3a"],
  outline: "#8cc279",
  hover: "#4a8f3a",
  seam: ["#ffffff", 0.14],
};

/** Field glyphs from barely-there dots to forest green. */
export const LIGHT_FIELD = ["#efeee6", "#dddac8", "#93c07e", "#2f7a22"];

// What the page-wide field keeps clear of: header text, and anything a
// page marks with `pp-clear` (text that sits straight on the paper).
// Panels and cards are opaque, so they simply cover it.
const FIELD_MASK = ".pp-head .pp-kicker, .pp-head .rs-atitle canvas, .pp-head__meta, .pp-head__extra > *, .pp-head__rule, .pp-sec, .pp-clear";

/**
 * The background of the light pages: one faint ASCII field fixed to the
 * viewport that reacts to the pointer. Pages scroll over it; it is
 * mounted once by the app shell (not by each page), so it carries on
 * between pages.
 */
export function PaperField() {
  return <AsciiField scope="page" parallax={0} calm className="pp-field" stops={LIGHT_FIELD} mask={FIELD_MASK} contrast={0.5} />;
}

/**
 * Page header band: a kicker that decodes, the title in block letters
 * (the real heading text stays for screen readers), a meta line and
 * optional extras (stats).
 */
export function PaperHeader({ kicker, title, lines, accent, meta, children }) {
  return (
    <header className="pp-head">
      <div className="pp-head__inner">
        <p className="pp-kicker">
          <DecodeText text={kicker} start="mount" delay={80} />
        </p>
        <h1 className="pp-head__title">
          <span className="pp-sr">{title}</span>
          <AsciiTitle lines={lines} accent={accent} palette={LIGHT_TITLE} />
        </h1>
        {meta && <p className="pp-head__meta">{meta}</p>}
        {children && <div className="pp-head__extra">{children}</div>}
        <span className="pp-head__rule px-rule px-rule--draw" aria-hidden="true" />
      </div>
    </header>
  );
}

/** Steps its content in (stepped rise + fade) the first time it scrolls into view. */
export function Reveal({ as: Tag = "div", delay = 0, className = "", style, children, ...rest }) {
  const ref = useRef(null);
  const seen = useInViewOnce(ref, "0px 0px -8% 0px");
  return (
    <Tag
      ref={ref}
      className={`pp-reveal${seen ? " is-in" : ""} ${className}`}
      style={{ "--d": `${delay}ms`, ...style }}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/** Section heading: index tag, title, scale rule, optional note on the right. */
export function SectionHead({ index, title, note, as: Tag = "h2" }) {
  return (
    <Reveal className="pp-sec">
      {index && <span className="pp-sec__index">{index}</span>}
      <Tag className="pp-sec__title">{title}</Tag>
      <span className="pp-sec__rule px-rule" aria-hidden="true" />
      {note && <span className="pp-sec__note">{note}</span>}
    </Reveal>
  );
}

/** Title bar of a panel: label on the left, status squares on the right. */
export const PanelBar = ({ label, children }) => (
  <div className="pp-bar">
    <span className="pp-bar__label">{label}</span>
    <span className="pp-bar__right">
      {children}
      <span className="pp-bar__dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </span>
  </div>
);

/** Counts up to `value` in stepped frames once it is seen. */
export function CountUp({ value, duration = 700 }) {
  const ref = useRef(null);
  const seen = useInViewOnce(ref);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!seen) return undefined;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setShown(value);
      return undefined;
    }
    const t0 = performance.now();
    let timer = 0;
    const tick = () => {
      const p = Math.min(1, (performance.now() - t0) / duration);
      setShown(Math.round(value * p));
      if (p < 1) timer = window.setTimeout(tick, 60);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [seen, value, duration]);
  return <span ref={ref}>{shown}</span>;
}

// ── dithered images ─────────────────────────────────────────────────────
const INK = [31, 32, 24];
const PAPER = [255, 255, 255];

/** Atkinson dither of `img`, cover-cropped to w×h, in ink and paper. */
const CREAM = [244, 243, 236];

/**
 * Photo tone for a 1-bit plate: stretch the 1st-99th percentile of the
 * luminance to full range, then lift the midtones until the mean sits at
 * `mean`, so plates read mostly paper with ink in the shadows.
 */
function autoTone(g, mean) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < g.length; i++) hist[Math.max(0, Math.min(255, g[i] | 0))]++;
  const pick = (q) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= q * g.length) return v;
    }
    return 255;
  };
  const lo = pick(0.01);
  const hi = Math.max(lo + 1, pick(0.99));
  let sum = 0;
  for (let i = 0; i < g.length; i++) {
    g[i] = Math.max(0, Math.min(1, (g[i] - lo) / (hi - lo)));
    sum += g[i];
  }
  const m = sum / g.length;
  const gamma = m > 0.001 && m < 0.999 ? Math.log(mean) / Math.log(m) : 1;
  for (let i = 0; i < g.length; i++) g[i] = Math.pow(g[i], gamma) * 255;
}

function ditherInto(canvas, img, w, h, threshold, tone, paper) {
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const iw = img.naturalWidth;
  const ih = img.naturalHeight;
  let sw = iw;
  let sh = ih;
  if (iw / ih > w / h) sw = ih * (w / h);
  else sh = iw / (w / h);
  ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  const d = data.data;
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  if (tone === "auto") autoTone(g, 0.66);
  const spread = (x, y, e) => {
    if (x >= 0 && x < w && y < h) g[y * w + x] += e;
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const v = g[i] > threshold ? 255 : 0;
      const e = (g[i] - v) / 8;
      spread(x + 1, y, e);
      spread(x + 2, y, e);
      spread(x - 1, y + 1, e);
      spread(x, y + 1, e);
      spread(x + 1, y + 1, e);
      spread(x, y + 2, e);
      const c = v ? paper : INK;
      d[i * 4] = c[0];
      d[i * 4 + 1] = c[1];
      d[i * 4 + 2] = c[2];
      d[i * 4 + 3] = 255;
    }
  }
  ctx.putImageData(data, 0, 0);
}

/**
 * An image shown as a 1-bit ink dither over its colour original.
 * mode "hover": the dither wipes away while a `.pp-dither-host` ancestor
 *   is hovered or focused, and wipes back after.
 * mode "reveal": the dither wipes away once, shortly after it is seen.
 * `width`/`height` are the dither's resolution (and aspect ratio).
 * `tone="auto"` levels a photo first (see autoTone); `paper="cream"`
 * draws the light pixels in the panel cream instead of white. `lazy`
 * waits to load the image until it is within a screen of the viewport.
 * `srcSmall` is a smaller copy, used when the picture is at most
 * `smallHeight` device pixels tall (a desktop screen, say).
 */
export function DitherImage({
  src,
  srcSmall,
  smallHeight = 400,
  alt = "",
  width = 120,
  height = 160,
  threshold = 128,
  mode = "hover",
  tone = "none",
  paper = "white",
  lazy = false,
  className = "",
}) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const [state, setState] = useState("loading"); // loading | ready | plain
  const [chosen, setChosen] = useState(null);
  const seen = useInViewOnce(wrap, "0px 0px -10% 0px");
  const near = useInViewOnce(wrap, "100% 0px 100% 0px");
  const go = !lazy || near;

  useEffect(() => {
    if (!src || !go) return undefined;
    let alive = true;
    setState("loading");
    // the smaller copy, where it still covers the picture's device pixels
    const tall = wrap.current ? wrap.current.clientHeight * (window.devicePixelRatio || 1) : Infinity;
    const use = srcSmall && tall <= smallHeight ? srcSmall : src;
    setChosen(use);
    const img = new Image();
    if (/^https?:/.test(use) && !use.startsWith(window.location.origin)) img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!alive || !canvas.current) return;
      try {
        ditherInto(canvas.current, img, width, height, threshold, tone, paper === "cream" ? CREAM : PAPER);
        setState("ready");
      } catch (e) {
        setState("plain"); // a cross-origin image without CORS: show it as it is
      }
    };
    img.onerror = () => alive && setState("plain");
    img.src = use;
    return () => {
      alive = false;
    };
  }, [src, srcSmall, smallHeight, width, height, threshold, tone, paper, go]);

  const revealed = mode === "reveal" && seen && state === "ready";
  return (
    <span
      ref={wrap}
      className={`pp-dither pp-dither--${mode} is-${state}${revealed ? " is-revealed" : ""} ${className}`}
      style={{ "--ar": `${width} / ${height}` }}
    >
      {go && chosen && <img className="pp-dither__color" src={chosen} alt={alt} decoding="async" loading="lazy" />}
      <canvas ref={canvas} className="pp-dither__bits" aria-hidden="true" />
    </span>
  );
}
