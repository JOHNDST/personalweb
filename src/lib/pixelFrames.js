// Pixel-art frames for the whole site.
//
// Every panel, window, card, button and chip is framed by a small 9-slice
// image drawn on a 2px pixel unit: a 1-unit line with stair-stepped
// (notched) corners, a solid fill, and a hard shadow offset down-right that
// follows the same notch. It is applied with CSS `border-image`, so any
// element can wear one without extra markup:
//
//   border: 2px solid transparent;
//   border-image: var(--pf-lg2) var(--geo-lg2);
//
// --pf-*  are the images (colours), defined per palette on a selector;
// --geo-* are the matching slice/width/outset values, in pixel-ui.css.
// The element's own background must stay transparent, or it would show in
// the notches; the fill comes from the image. A palette with no fill draws
// only the ring and its shadow, for an element that paints its own middle
// (with background-clip: padding-box, clear of the notches).
//
// Two shapes:  lg = 2-step notch (panels, cards, windows, buttons)
//              sm = 1-step notch (chips, tags, small buttons, HUD boxes)
// Shadow offset in units: lg 0-3, sm 0-2. Names: --pf-lg2 (rest),
// --pf-lgh3 (hover: lifted, hover colours), --pf-lg1 (pressed),
// --pf-lg0 (flat, no shadow); likewise --pf-sm1 / --pf-smh2 / --pf-sm0.

const UNIT = 2; // CSS px per frame pixel

/** Rows of a w×h rectangle with `n`-step notched corners, as [x, y, w, h] in units. */
function notched(x0, y0, w, h, n) {
  const rects = [];
  for (let i = 0; i < n; i++) {
    const inset = n - i;
    rects.push([x0 + inset, y0 + i, w - 2 * inset, 1]);
    rects.push([x0 + inset, y0 + h - 1 - i, w - 2 * inset, 1]);
  }
  rects.push([x0, y0 + n, w, h - 2 * n]);
  return rects;
}

/**
 * The 9-slice frame image for `colors` with an `n`-step notch and `s`-unit
 * shadow. The middle of the image is `max(1, s)` units long, so the row
 * and column the slicer stretches cross both the frame and its shadow
 * where neither is stepping in at a corner. In units, the slices are then
 *   top/left = max(n + 1, s + n),  right/bottom = size - top/left - 1,
 * which is what the --geo-* tokens in pixel-ui.css encode (x2 for px).
 */
export function frameSvg({ line, fill, shadow }, n, s) {
  const corner = n + 1;
  const fw = corner * 2 + Math.max(1, s); // corner + middle + corner
  const size = fw + s;
  const parts = [];
  const d = (rects) => rects.map(([x, y, w, h]) => `M${x * UNIT} ${y * UNIT}h${w * UNIT}v${h * UNIT}h${-w * UNIT}z`).join("");
  const paint = (rects, color) => {
    if (!color) return;
    parts.push(`<path fill="${color}" d="${d(rects)}"/>`);
  };
  const outer = notched(0, 0, fw, fw, n);
  const inner = notched(1, 1, fw - 2, fw - 2, Math.max(0, n - 1));
  if (fill) {
    if (s > 0) paint(notched(s, s, fw, fw, n), shadow);
    paint(outer, line);
    paint(inner, fill);
  } else {
    // no fill: the element's own background shows through, so the line is
    // a ring and the shadow only shows outside it (evenodd cuts the overlaps)
    if (s > 0) parts.push(`<path fill="${shadow}" fill-rule="evenodd" d="${d(notched(s, s, fw, fw, n))}${d(outer)}"/>`);
    parts.push(`<path fill="${line}" fill-rule="evenodd" d="${d(outer)}${d(inner)}"/>`);
  }
  const px = size * UNIT;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${px} ${px}" shape-rendering="crispEdges">${parts.join("")}</svg>`;
}

export const frameUrl = (colors, n, s) => `url("data:image/svg+xml,${encodeURIComponent(frameSvg(colors, n, s))}")`;

/**
 * The custom properties for one palette. `hover` overrides colours for the
 * hover images (a lifted frame often turns its shadow to the accent).
 */
export function paletteVars({ line, fill, shadow, hover = {} }) {
  const rest = { line, fill, shadow };
  const hov = { ...rest, ...hover };
  return {
    "--pf-lg0": frameUrl(rest, 2, 0),
    "--pf-lg1": frameUrl(rest, 2, 1),
    "--pf-lg2": frameUrl(rest, 2, 2),
    "--pf-lgh2": frameUrl(hov, 2, 2),
    "--pf-lgh3": frameUrl(hov, 2, 3),
    "--pf-sm0": frameUrl(rest, 1, 0),
    "--pf-sm1": frameUrl(rest, 1, 1),
    "--pf-smh1": frameUrl(hov, 1, 1),
    "--pf-smh2": frameUrl(hov, 1, 2),
  };
}

// ── palettes ────────────────────────────────────────────────────────────
const INK = "#1f2018";
const PAPER = "#ffffff";
const PANEL = "#f4f3ec";
const GREEN = "#235d19";
const GREEN2 = "#4a8f3a";
const GREY = "#c9c8bf";
const GREY2 = "#8b8c80";

// Research (dark phosphor)
const D_BG = "#050a07";
const D_PANEL = "#0a140e";
const D_FRAME = "#24503a";
const D_FRAME_HI = "#3f8a5a";
const D_ACCENT = "#7dff9a";
const D_SHADOW = "#1c5a33";

// The News category tones (see pages/news/style.css)
const NEWS_TONES = {
  all: INK,
  review: "#6b4f1d",
  paper: "#235d19",
  talk: "#1d4f6b",
  award: "#a14a00",
  tool: "#4b2e83",
  milestone: "#7a1f4f",
  update: "#585952",
};

/**
 * [selector, palette] pairs; a palette's variables apply to the selector
 * and inherit down. Each `.pxp-*` palette also lists the existing
 * component classes that wear it, so those components need no extra
 * markup. Later entries win over earlier ones at equal specificity.
 */
export const PALETTES = [
  // light (day) pages; paper is the default everywhere
  [":root, .pxp-paper", { line: INK, fill: PAPER, shadow: INK, hover: { shadow: GREEN } }],
  [".pxp-panel, .about-interests, .pc__face", { line: INK, fill: PANEL, shadow: INK, hover: { shadow: GREEN } }],
  [".pxp-accent, .pp-btn, .ac_btn, .name-alias, .md-back",
    { line: GREEN, fill: PAPER, shadow: INK, hover: { shadow: GREEN } }],
  [".pxp-solid, .pp-btn--solid, #button_p", { line: GREEN, fill: GREEN, shadow: INK, hover: { line: GREEN2, fill: GREEN2, shadow: GREEN } }],
  [".pxp-ink, .pp-sec__index, .pc__sigil, .pc__award", { line: INK, fill: INK, shadow: GREY, hover: { shadow: GREY2 } }],
  [".pxp-chip, .pp-chip, .pf-filter", { line: INK, fill: PAPER, shadow: GREY, hover: { shadow: GREY2 } }],
  [".pxp-chip-on, .pp-chip.is-on, .pf-filter.is-on, .retro-btn.is-on", { line: INK, fill: INK, shadow: GREY, hover: { shadow: GREY2 } }],
  [".pxp-mark", { line: GREEN, fill: "#e9f2e4", shadow: GREY, hover: { shadow: GREEN2 } }],
  [".retro-window__close", { line: INK, fill: "#ff5f57", shadow: GREY, hover: { shadow: GREY2 } }],
  // News: filter chips carry the tone class themselves; an entry's badge
  // takes the tone of its list item. The highlights (every category but the
  // review log) are cards framed in their tone; the latest entry's window
  // stays ink unless it is a highlight.
  ...Object.entries(NEWS_TONES).flatMap(([k, tone]) => [
    [`.news-item--hi.news-tone--${k}`, { line: tone, fill: PAPER, shadow: GREY, hover: { shadow: tone } }],
    [`.news-chip.news-tone--${k}, .news-item.news-tone--${k} .news-badge`,
      { line: tone, fill: PAPER, shadow: GREY, hover: { shadow: GREY2 } }],
    [`.news-chip.news-tone--${k}.is-on, .news-item--hi.news-tone--${k} .news-badge, .news-item.is-focus.news-tone--${k} .news-badge, .news-item.is-latest.news-tone--${k} .news-badge`,
      { line: tone, fill: tone, shadow: GREY, hover: { shadow: GREY2 } }],
  ]),
  // Research (dark)
  [".rs-page, .pxp-dark", { line: D_FRAME_HI, fill: D_PANEL, shadow: D_SHADOW, hover: { shadow: "#2f8f55" } }],
  [".pxp-dark-btn, .rs-btn", { line: D_ACCENT, fill: D_BG, shadow: D_SHADOW, hover: { shadow: "#2f8f55" } }],
  [".pxp-dark-chip, .rs-chip, .rs-index__n, .rs-index__l, body:has(.rs-page) .stick_follow_icon, body:has(.rs-page) .menu_links",
    { line: D_FRAME_HI, fill: D_BG, shadow: D_SHADOW, hover: { line: D_ACCENT } }],
  [".pxp-dark-solid, .rs-btn--solid, .rs-chip--solid, .rs-index a.is-on .rs-index__n, .rs-shelf__item.is-on .rs-shelf__code",
    { line: D_ACCENT, fill: D_ACCENT, shadow: D_SHADOW, hover: { line: "#a8ffbb", fill: "#a8ffbb", shadow: "#2f8f55" } }],
  [".pxp-dark-hud, .rs-plan, .rs-steps, .rs-params, .rs-hero__hud, .rs-tag, .rs-axis, .rs-legend--stack",
    { line: D_FRAME, fill: "#040906", shadow: "#000000", hover: { line: D_FRAME_HI } }],
  [".rs-tag.is-on", { line: "#000000", fill: "#7dff9a", shadow: "#000000" }],
  [".rs-tag--best", { line: "#000000", fill: "#ffd23f", shadow: "#000000" }],
  // the tree game (components/citygame): dark on Research, paper on About
  [".cg--dark .cg-btn, .cg--dark .cg-stat, .cg--dark .cg-budget, .cg--dark .cg-settings",
    { line: D_FRAME_HI, fill: "#040906", shadow: "#000000", hover: { line: D_ACCENT, shadow: D_SHADOW } }],
  [".cg--dark .cg-btn.is-on", { line: D_ACCENT, fill: D_ACCENT, shadow: D_SHADOW, hover: { line: "#a8ffbb", fill: "#a8ffbb", shadow: "#2f8f55" } }],
  [".cg--light", { line: INK, fill: PANEL, shadow: INK, hover: { shadow: GREEN } }],
  [".cg--light .cg-btn, .cg--light .cg-stat, .cg--light .cg-budget, .cg--light .cg-settings, .cg--light .rs-steps",
    { line: INK, fill: PAPER, shadow: GREY, hover: { shadow: GREY2 } }],
  [".cg--light .cg-btn.is-on", { line: INK, fill: INK, shadow: GREY, hover: { shadow: GREY2 } }],
  // the optimizer: a frame with no fill, so its rainbow background shows
  [".cg--dark .cg-btn.cg-btn--rainbow", { line: "#f2efe4", fill: null, shadow: "#000000", hover: { shadow: D_SHADOW } }],
  [".cg--light .cg-btn.cg-btn--rainbow", { line: INK, fill: null, shadow: GREY, hover: { shadow: GREY2 } }],
];

/** Frame variables for a tone computed at runtime (e.g. a toned button). */
const toneCache = new Map();
export function toneVars(colors) {
  const key = JSON.stringify(colors);
  if (!toneCache.has(key)) toneCache.set(key, paletteVars(colors));
  return toneCache.get(key);
}

let installed = false;

/** Writes every palette's variables into one <style> element (once). */
export function installPixelFrames() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  const css = PALETTES.map(([selector, pal]) => {
    const vars = paletteVars(pal);
    return `${selector}{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";")}}`;
  }).join("\n");
  const style = document.createElement("style");
  style.id = "pixel-frames";
  style.textContent = css;
  document.head.appendChild(style);
}
