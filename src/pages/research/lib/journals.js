import { fbm, hash2, hashString } from "./utils";

/** "Ecological Indicators, 2024, 158, 111380" → journal, year, the rest. */
export function parseCitation(date = "") {
  const m = date.match(/^(.*?),\s*(\d{4})\b\s*,?\s*(.*)$/);
  if (!m) return { journal: date, year: "", rest: "" };
  return { journal: m[1].trim(), year: m[2], rest: m[3].trim() };
}

const MONOGRAMS = {
  Water: "WATER",
  "Landscape and Urban Planning": "LAUP",
};

/** Initials of the journal name, skipping connectives: "Land Use Policy" → LUP. */
export function monogram(journal) {
  if (MONOGRAMS[journal]) return MONOGRAMS[journal];
  return journal
    .split(/[\s&]+/)
    .filter((w) => w && !/^(of|and|the|for|in|on)$/i.test(w))
    .map((w) => w[0].toUpperCase())
    .join("");
}

// Cover look per journal: a generative ASCII pattern and two tones. These
// are abstract stand-ins, not the publishers' covers.
const STYLES = {
  "Ecological Indicators": { pattern: "contour", paper: "#e9f0e3", ink: "#235d19" },
  Water: { pattern: "wave", paper: "#e3eef4", ink: "#1d4f6b" },
  "Journal of Beijing Forestry University": { pattern: "forest", paper: "#eef0e1", ink: "#3f5f1a" },
  "Landscape Architecture": { pattern: "plan", paper: "#f2ece3", ink: "#7a1f4f" },
  "Environmental Modelling & Software": { pattern: "binary", paper: "#16211a", ink: "#7dff9a", dark: true },
  "Land Use Policy": { pattern: "parcel", paper: "#f4eadb", ink: "#a14a00" },
  "Landscape and Urban Planning": { pattern: "blocks", paper: "#e9e9e3", ink: "#1f2018" },
  "Journal of Environmental Management": { pattern: "network", paper: "#e6edf0", ink: "#1d4f6b" },
};

export const coverStyle = (journal) =>
  STYLES[journal] || { pattern: "contour", paper: "#eeeee8", ink: "#1f2018" };

const COLS = 28;
const ROWS = 19;

const PATTERNS = {
  contour: (x, y, s) => {
    const band = (px, py) => Math.floor(fbm(px * 0.11 + s, py * 0.16 + s * 0.5, 3) * 9);
    const b = band(x, y);
    if (b !== band(x + 1, y) || b !== band(x, y + 1)) return b % 2 ? "~" : "-";
    return b % 3 === 0 ? "." : " ";
  },
  wave: (x, y, s) => {
    const v = Math.sin(x * 0.45 + y * 1.3 + s) + Math.sin(x * 0.17 - y * 0.6 + s * 2) * 0.6;
    return v > 1.05 ? "~" : v > 0.55 ? "-" : v > 0.2 ? "." : " ";
  },
  forest: (x, y, s) => {
    if (y >= ROWS - 2) return y === ROWS - 2 ? "_" : ".";
    const k = hash2(x, Math.floor(y / 3), s);
    if (y % 3 === 0 && k < 0.35) return "^";
    if (y % 3 === 1 && hash2(x, Math.floor((y - 1) / 3), s) < 0.35) return "|";
    return k > 0.93 ? "." : " ";
  },
  plan: (x, y, s) => {
    const gx = x % 7 === 0;
    const gy = y % 5 === 0;
    if (gx && gy) return "+";
    if (gy) return "-";
    if (gx) return "|";
    return hash2(Math.floor(x / 7), Math.floor(y / 5), s) > 0.62 ? "#" : " ";
  },
  binary: (x, y, s) => {
    const col = hash2(x, 0, s);
    if (col < 0.35) return " ";
    const k = hash2(x, y, s + 1);
    return k < 0.45 ? "0" : k < 0.9 ? "1" : " ";
  },
  parcel: (x, y, s) => {
    const cx = Math.floor((x + hash2(0, Math.floor(y / 4), s) * 5) / 6);
    const cy = Math.floor(y / 4);
    if (y % 4 === 0) return "_";
    if ((x + Math.floor(hash2(0, cy, s) * 5)) % 6 === 0) return "|";
    return hash2(cx, cy, s + 3) > 0.55 ? ":" : " ";
  },
  blocks: (x, y, s) => {
    const street = x % 5 === 4 || y % 4 === 3;
    if (street) return " ";
    const h = hash2(Math.floor(x / 5), Math.floor(y / 4), s);
    return h > 0.3 ? "#" : "=";
  },
  network: (x, y, s) => {
    const nx = x % 6 === 2;
    const ny = y % 5 === 2;
    const k = hash2(Math.floor(x / 6), Math.floor(y / 5), s);
    if (nx && ny) return k > 0.25 ? "o" : " ";
    if (ny && hash2(Math.floor(x / 6), Math.floor(y / 5), s + 5) > 0.35) return "-";
    if (nx && hash2(Math.floor(x / 6), Math.floor(y / 5), s + 9) > 0.45) return "|";
    return " ";
  },
};

// How much ink each pattern character carries, for pixel-sized sampling.
const DENSITY = {
  " ": 0, ".": 0.2, "'": 0.2, ",": 0.2, ":": 0.32, _: 0.42, "-": 0.46, "~": 0.52,
  "|": 0.52, "^": 0.62, "=": 0.62, "+": 0.62, o: 0.72, "0": 0.82, "1": 0.82,
  "#": 0.92, "%": 0.92, "@": 1,
};

/** The journal's cover pattern sampled at pixel (u, v), as ink density 0-1. */
export function coverTexel(journal, u, v) {
  const { pattern } = coverStyle(journal);
  const s = (hashString(journal) % 997) + 1;
  const fn = PATTERNS[pattern] || PATTERNS.contour;
  const ch = fn(u, v, s);
  return DENSITY[ch] ?? 0.5;
}

const cache = new Map();

/** Deterministic ASCII texture for a journal's cover. */
export function coverAscii(journal) {
  if (cache.has(journal)) return cache.get(journal);
  const { pattern } = coverStyle(journal);
  const s = (hashString(journal) % 997) + 1;
  const fn = PATTERNS[pattern] || PATTERNS.contour;
  const lines = [];
  for (let y = 0; y < ROWS; y++) {
    let line = "";
    for (let x = 0; x < COLS; x++) line += fn(x, y, s);
    lines.push(line);
  }
  const out = lines.join("\n");
  cache.set(journal, out);
  return out;
}
