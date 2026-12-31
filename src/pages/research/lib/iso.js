// Tiny software renderer for the shelf's pixel-art sprites: the papers as
// books and the design cases as presentation boards.
//
// The sprites are drawn in oblique projection: the front face is an
// undistorted rectangle, so the lettering on a cover reads straight, and
// depth recedes up and to the right along the classic 2:1 pixel-art line:
//   sx = OX + x + z / 2
//   sy = OY - y - z / 4
// with x to the right, y up and z away from the viewer. Every face is a
// parallelogram on screen and is filled by inverse mapping from screen
// pixels, which leaves no holes and keeps each texel one hard pixel. Side
// faces are textured per screen pixel (a texel is 2 units of depth across
// the side, 4 across the top).

import { coverStyle, coverTexel, monogram } from "./journals";

// ── pixel fonts: 3x5 for small print, 5x7 for cover lettering ──────────
const F3 = {
  A: "010101111101101", B: "110101110101110", C: "011100100100011", D: "110101101101110",
  E: "111100110100111", F: "111100110100100", G: "011100101101011", H: "101101111101101",
  I: "111010010010111", J: "001001001101010", K: "101101110101101", L: "100100100100111",
  M: "101111111101101", N: "110101101101101", O: "010101101101010", P: "110101110100100",
  Q: "010101101110011", R: "110101110101101", S: "011100010001110", T: "111010010010010",
  U: "101101101101111", V: "101101101101010", W: "101101111111101", X: "101101010101101",
  Y: "101101010010010", Z: "111001010100111",
  0: "111101101101111", 1: "010110010010111", 2: "111001111100111", 3: "111001111001111",
  4: "101101111001001", 5: "111100111001111", 6: "111100111101111", 7: "111001001001001",
  8: "111101111101111", 9: "111101111001111", "-": "000000111000000", " ": "000000000000000",
};

const F5 = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01111", "10000", "10000", "10000", "10000", "10000", "01111"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01111", "10000", "10000", "10011", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["11111", "00100", "00100", "00100", "00100", "00100", "11111"],
  J: ["00111", "00001", "00001", "00001", "10001", "10001", "01110"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
};

const width3 = (str) => Math.max(0, str.length * 4 - 1);
const width5 = (str) => Math.max(0, str.length * 6 - 1);

function text3(put, x, y, str) {
  [...str.toUpperCase()].forEach((ch, i) => {
    const g = F3[ch] || F3[" "];
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if (g[r * 3 + c] === "1") put(x + i * 4 + c, y + r);
  });
}

function text5(put, x, y, str) {
  [...str.toUpperCase()].forEach((ch, i) => {
    const g = F5[ch];
    if (!g) return;
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (g[r][c] === "1") put(x + i * 6 + c, y + r);
  });
}

// ── colour helpers ──────────────────────────────────────────────────────
export const rgb = (hex) => {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (c, k) => [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];

// ── pixel buffer ────────────────────────────────────────────────────────
export class PixBuf {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
    this.solid = new Uint8Array(w * h);
  }

  clear() {
    this.data.fill(0);
    this.solid.fill(0);
  }

  set(x, y, c, solid = true, a = 255) {
    x |= 0;
    y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    this.data[i] = c[0];
    this.data[i + 1] = c[1];
    this.data[i + 2] = c[2];
    this.data[i + 3] = a;
    this.solid[y * this.w + x] = solid ? 1 : 0;
  }

  isSolid(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
    return this.solid[y * this.w + x] === 1;
  }

  // A 1px outline around the solid silhouette. Neighbours include the
  // diagonals, so stair-stepped edges (like a swinging cover) get an
  // unbroken stroke. No rim light: the sprites stay flat.
  finish(outline) {
    const { w, h, data } = this;
    const edge = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (this.isSolid(x, y)) continue;
        let near = false;
        for (let dy = -1; dy <= 1 && !near; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if ((dx || dy) && this.isSolid(x + dx, y + dy)) {
              near = true;
              break;
            }
          }
        }
        if (near) edge.push([x, y]);
      }
    }
    edge.forEach(([x, y]) => {
      const i = (y * w + x) * 4;
      data[i] = outline[0];
      data[i + 1] = outline[1];
      data[i + 2] = outline[2];
      data[i + 3] = 255;
    });
  }

  draw(ctx) {
    ctx.putImageData(new ImageData(this.data, this.w, this.h), 0, 0);
  }
}

// ── faces ───────────────────────────────────────────────────────────────

/** Screen position of a world point (oblique projection, see the top). */
const project = (O, x, y, z) => [O.x + x + z / 2, O.y - y - z / 4];

// one texel across a side face (2 units of depth) and across a top face (4)
const SIDE = [1, -0.5];
const TOP = [-2, 1];

/**
 * Fills the parallelogram whose texel (u, v) lands at p0 + u * a + v * b
 * (all on screen), u in [0, nu), v in [0, nv), with tex(u, v). Texel v runs
 * from the face's top down. Faces seen edge-on are skipped.
 */
function face(buf, p0, a, b, nu, nv, tex, solid = true, alpha = 255) {
  const det = a[0] * b[1] - a[1] * b[0];
  if (Math.abs(det) < 0.05) return;
  const xs = [p0[0], p0[0] + a[0] * nu, p0[0] + b[0] * nv, p0[0] + a[0] * nu + b[0] * nv];
  const ys = [p0[1], p0[1] + a[1] * nu, p0[1] + b[1] * nv, p0[1] + a[1] * nu + b[1] * nv];
  const x0 = Math.floor(Math.min(...xs));
  const x1 = Math.ceil(Math.max(...xs));
  const y0 = Math.floor(Math.min(...ys));
  const y1 = Math.ceil(Math.max(...ys));
  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      // the pixel's centre, in the face's texel coordinates
      const dx = px + 0.5 - p0[0];
      const dy = py + 0.5 - p0[1];
      const u = (dx * b[1] - dy * b[0]) / det;
      const v = (a[0] * dy - a[1] * dx) / det;
      if (u < 0 || v < 0 || u >= nu || v >= nv) continue;
      buf.set(px, py, tex(Math.floor(u), Math.floor(v)), solid, alpha);
    }
  }
}

/** Ground shadow under a footprint w wide and d deep, nudged right. */
function shadow(buf, O, w, d, extra = 0) {
  const col = [0, 0, 0];
  const p0 = project({ x: O.x + 1, y: O.y + 1 }, -extra, 0, d);
  face(buf, p0, [1, 0], TOP, w + 1 + extra, d / 4 + 1, () => col, false, 110);
}

// ── the book ────────────────────────────────────────────────────────────
// A journal standing on the shelf, its cover facing the reader: W x H
// cover, D deep (on screen D / 2 across, D / 4 up). The canvas leaves room
// on the left for the open cover, above for the lift and below for the
// shadow and the cover's swing toward the reader.
export const BOOK = { W: 28, H: 36, D: 12, CW: 56, CH: 52, OX: 18, OY: 44 };
export const BOOK_OPEN = 96; // degrees the cover swings open to

/**
 * The cover, the inside of the cover and the title page, as W x H texel
 * arrays (row 0 at the top). The cover: the journal's initials in large
 * letters on a solid band, its pattern below, the year at the foot.
 */
export function bookTextures(journal, year) {
  const { W, H } = BOOK;
  const st = coverStyle(journal);
  const paper = rgb(st.paper);
  const ink = rgb(st.ink);
  const mono = monogram(journal).slice(0, 5);

  const cover = new Array(W * H);
  const put = (u, v, c) => {
    if (u >= 0 && v >= 0 && u < W && v < H) cover[v * W + u] = c;
  };
  for (let v = 0; v < H; v++) {
    for (let u = 0; u < W; u++) {
      let c = paper;
      // the journal's pattern, faint, between the band and the year
      if (v >= 17 && v <= H - 11 && u >= 2 && u <= W - 3) c = mix(paper, ink, coverTexel(journal, u, v) * 0.42);
      if (u === 0 || v === 0 || u === W - 1 || v === H - 1) c = mix(paper, ink, 0.75);
      if (u === 1) c = mix(paper, ink, 0.35); // hinge crease
      cover[v * W + u] = c;
    }
  }
  // the initials, knocked out of a solid band of the journal's ink
  const big = width5(mono) <= W - 6;
  const band = [3, big ? 13 : 11];
  for (let v = band[0]; v <= band[1]; v++) for (let u = 2; u <= W - 3; u++) put(u, v, ink);
  if (big) text5((u, v) => put(u, v, paper), 2 + Math.floor((W - 4 - width5(mono)) / 2), band[0] + 2, mono);
  else text3((u, v) => put(u, v, paper), 2 + Math.floor((W - 4 - width3(mono)) / 2), band[0] + 2, mono);
  // a rule under the band, and the year at the foot
  for (let u = 2; u <= W - 3; u++) put(u, band[1] + 2, mix(paper, ink, 0.6));
  text3((u, v) => put(u, v, ink), 3, H - 8, String(year));

  // the inside of the cover: a flat endpaper with a darker edge
  const inside = new Array(W * H);
  const endpaper = mix(paper, [255, 255, 255], 0.35);
  const endEdge = mix(paper, ink, 0.6);
  for (let v = 0; v < H; v++) {
    for (let u = 0; u < W; u++) {
      const edge = u === 0 || v === 0 || u === W - 1 || v === H - 1;
      inside[v * W + u] = edge ? endEdge : endpaper;
    }
  }

  // the title page under the cover: initials, a rule, the year, text lines
  const page = rgb("#f2eee0");
  const title = new Array(W * H).fill(page);
  const tput = (u, v, c) => {
    if (u >= 0 && v >= 0 && u < W && v < H) title[v * W + u] = c;
  };
  const dark = rgb("#2a2c24");
  const grey = rgb("#b9b3a0");
  if (big) text5((u, v) => tput(u, v, ink), 4, 4, mono);
  else text3((u, v) => tput(u, v, ink), 4, 4, mono);
  for (let u = 4; u < W - 4; u += 2) tput(u, 14, dark);
  text3((u, v) => tput(u, v, dark), 4, 17, String(year));
  [24, 27, 30, 33].forEach((v, i) => {
    const len = [19, 15, 18, 10][i];
    for (let u = 4; u < 4 + len; u++) tput(u, v, grey);
  });
  for (let v = 0; v < H; v++) tput(0, v, rgb("#cfc8b2"));

  return { cover, inside, title, paper, ink, style: st };
}

const PAGE_A = rgb("#efe9d6");
const PAGE_B = rgb("#d8cfb7");

/**
 * Draws the book with its cover swung open by `deg` (0 closed) about the
 * spine edge, toward the reader, lifted `lift` pixels.
 */
export function renderBook(buf, tex, deg = 0, lift = 0) {
  const { W, H, D, OX, OY } = BOOK;
  buf.clear();
  const O = { x: OX, y: OY - lift };
  shadow(buf, { x: OX, y: OY }, W, D, deg > 1 ? Math.round((deg / BOOK_OPEN) * 14) : 0);

  const back = shade(tex.ink, 0.55);
  const rows = D / 4; // the top face, back to front, one screen row each
  const cols = D / 2; // the fore-edge, front to back, one screen column each
  // the page block: its top, then the fore-edge on the right
  face(buf, project(O, 0, H, D), [1, 0], TOP, W, rows, (x, k) => {
    if (k === 0) return back;
    if (k === rows - 1) return shade(tex.ink, 0.7);
    return shade(k % 2 ? PAGE_A : PAGE_B, 1.04);
  });
  face(buf, project(O, W, H, 0), SIDE, [0, 1], cols, H, (k, v) => {
    if (k === cols - 1) return back;
    if (k === 0) return shade(mix(tex.paper, tex.ink, 0.35), 0.8);
    const c = k % 2 ? PAGE_A : PAGE_B;
    return shade(c, v > H - 3 ? 0.66 : 0.82);
  });
  // under an opening cover, the title page
  if (deg > 0.5) face(buf, project(O, 0, H, 0), [1, 0], [0, 1], W, H, (u, v) => tex.title[v * W + u]);
  // the cover, turned `deg` about the spine (x = 0, z = 0)
  const t = (deg * Math.PI) / 180;
  const a = [Math.cos(t) - Math.sin(t) / 2, Math.sin(t) / 4]; // one texel along the cover, on screen
  const frontShown = a[0] > 0;
  const k = Math.max(0.62, 1 - deg / 160);
  face(buf, project(O, 0, H, 0), a, [0, 1], W, H, (u, v) =>
    frontShown ? shade(tex.cover[v * W + u], k) : shade(tex.inside[v * W + u], 0.9)
  );
  buf.finish(rgb("#010302"));
}

// ── the presentation board ──────────────────────────────────────────────
// A design case as a drawing sheet on a board: the project's picture in a
// small colour palette, and a title block along the foot, as on an
// architect's sheet. W x H front, D deep.
export const BOARD = { W: 46, H: 34, D: 8, CW: 54, CH: 42, OX: 2, OY: 38 };

// the picture's palette: deep greens to paper, with a few earth and sky tones
const PALETTE = [
  "#0b1510", "#1f2a22", "#2f4a36", "#3f6b45", "#5f8f4f", "#8cb26b", "#c4d6a0",
  "#f2eee0", "#d7cbb0", "#a8916d", "#6b5640", "#4f6f86", "#8fb0c4", "#c9c8bf", "#7d7f76",
].map(rgb);

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/**
 * The project's image as the sheet's picture: scaled to cover the picture
 * area and mapped to the palette with a light ordered dither, so it stays
 * recognisable at this size.
 */
export function boardTexture(img) {
  const { W, H } = BOARD;
  const iw = W - 6;
  const ih = H - 12;
  const c = document.createElement("canvas");
  c.width = iw;
  c.height = ih;
  const ctx = c.getContext("2d");
  const scale = Math.max(iw / img.width, ih / img.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, (iw - img.width * scale) / 2, (ih - img.height * scale) / 2, img.width * scale, img.height * scale);
  const d = ctx.getImageData(0, 0, iw, ih).data;
  const out = new Array(iw * ih);
  for (let y = 0; y < ih; y++) {
    for (let x = 0; x < iw; x++) {
      const i = (y * iw + x) * 4;
      const t = (BAYER[(y % 4) * 4 + (x % 4)] / 16 - 0.5) * 24;
      const p = [d[i] + t, d[i + 1] + t, d[i + 2] + t];
      let best = PALETTE[0];
      let bd = Infinity;
      for (const q of PALETTE) {
        const e = (p[0] - q[0]) ** 2 * 0.3 + (p[1] - q[1]) ** 2 * 0.59 + (p[2] - q[2]) ** 2 * 0.11;
        if (e < bd) {
          bd = e;
          best = q;
        }
      }
      out[y * iw + x] = best;
    }
  }
  return { px: out, iw, ih };
}

const BOARD_EDGE = rgb("#1f2a22");
const SHEET = rgb("#f2eee0");
const TITLE_INK = rgb("#1f2018");
const TITLE_LINE = rgb("#c9c8bf");
const ACCENT = rgb("#7dff9a");

/** Draws the board, lifted `lift` pixels (on hover and when picked). */
export function renderBoard(buf, pic, lift = 0) {
  const { W, H, D, OX, OY } = BOARD;
  buf.clear();
  const O = { x: OX, y: OY - lift };
  shadow(buf, { x: OX, y: OY }, W, D);
  face(buf, project(O, 0, H, D), [1, 0], TOP, W, D / 4, () => shade(BOARD_EDGE, 1.5));
  face(buf, project(O, W, H, 0), SIDE, [0, 1], D / 2, H, () => shade(BOARD_EDGE, 0.9));
  face(buf, project(O, 0, H, 0), [1, 0], [0, 1], W, H, (u, v) => {
    if (u < 1 || v < 1 || u >= W - 1 || v >= H - 1) return shade(BOARD_EDGE, 1.25);
    // the title block along the foot: a dark strip with lines of text
    if (v >= H - 8) {
      if (v === H - 8) return TITLE_INK;
      if (u >= W - 8 && u < W - 3 && v >= H - 6 && v < H - 3) return ACCENT; // the sheet's mark
      if ((v === H - 6 && u >= 3 && u < 22) || (v === H - 4 && u >= 3 && u < 14)) return TITLE_LINE;
      return TITLE_INK;
    }
    if (u < 3 || v < 3 || u >= W - 3) return SHEET;
    if (v >= H - 9) return SHEET;
    if (!pic) return BOARD_EDGE;
    return pic.px[(v - 3) * pic.iw + (u - 3)] || SHEET;
  });
  buf.finish(rgb("#010302"));
}
