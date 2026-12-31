import { fbm, hash2, mulberry32 } from "../pages/research/lib/utils";

// A generated city, seen from above, on a grid of character cells (the
// Home background, components/AsciiCity). Deterministic for a seed and a
// grid size: a river with embankment drives and bridges, wide avenues on a
// loose grid plus one diagonal, a railway, local streets with gaps, and
// blocks built up by district: towers downtown, courtyard blocks around
// them, rows of houses further out, sheds by the lower river, parks and
// vacant lots.

export const K = {
  LAND: 0,
  STREET: 1,
  AVENUE: 2,
  WATER: 3,
  BRIDGE: 4,
  BUILDING: 5,
  GRASS: 6,
  TREE: 7,
  PATH: 8,
  LOT: 9, // vacant lot: a candidate site for green infrastructure
  GI: 10, // green infrastructure, planted
  PLAZA: 11,
  YARD: 12,
  RAIL: 13,
};

// building tones: 0 house, 1 low, 2 mid-rise, 3 tower, 4 shed
// avenue tones:   1 centre line running along x, 2 along y
// bridge tones:   1 crossing along x, 2 along y, 3 the railway bridge
// rail tones:     0 running along x, 1 a step up or down
// water tones:    0 river, 1 pond

const AVENUE_W = 3;

export function generateCity(cols, rows, seed = 11) {
  const n = cols * rows;
  const kind = new Uint8Array(n);
  const tone = new Uint8Array(n);
  const shade = new Uint8Array(n);
  const rand = mulberry32(seed);
  const at = (x, y) => y * cols + x;
  const inside = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows;
  const small = cols < 90; // phones: no diagonal, a narrower river

  // ── river ──────────────────────────────────────────────────────────────
  const riverX = (y) => cols * (0.76 - 0.16 * (y / rows)) + Math.sin(y * 0.045 + 1.3) * (small ? 3 : 10) + Math.sin(y * 0.12 + 0.4) * 2.5;
  const riverHalf = (y) => (small ? 2.6 : 6) + Math.sin(y * 0.07 + 2) * (small ? 0.8 : 1.6);
  for (let y = 0; y < rows; y++) {
    const cx = riverX(y);
    const w = riverHalf(y);
    for (let x = Math.round(cx - w); x <= Math.round(cx + w); x++) if (inside(x, y)) kind[at(x, y)] = K.WATER;
  }

  // ── avenues: a loose grid, bridging the river where the crossing is short ──
  const carve = (horizontal, pos, width, value, maxBridge) => {
    const len = horizontal ? cols : rows;
    const centre = pos + (width >> 1);
    const wet = (k) => (horizontal ? inside(k, centre) && kind[at(k, centre)] === K.WATER : inside(centre, k) && kind[at(centre, k)] === K.WATER);
    let k = 0;
    while (k < len) {
      let run = 0;
      while (k + run < len && wet(k + run)) run++;
      const bridge = run > 0 && run <= maxBridge;
      const span = run || 1;
      for (let s = 0; s < span; s++) {
        for (let d = 0; d < width; d++) {
          const x = horizontal ? k + s : pos + d;
          const y = horizontal ? pos + d : k + s;
          if (!inside(x, y)) continue;
          const i = at(x, y);
          if (run > 0) {
            if (!bridge) continue;
            kind[i] = K.BRIDGE;
            tone[i] = horizontal ? 1 : 2;
          } else if (kind[i] !== K.WATER && kind[i] !== K.BRIDGE) {
            kind[i] = value;
            tone[i] = value === K.AVENUE && d === width >> 1 ? (horizontal ? 1 : 2) : 0;
          }
        }
      }
      k += span;
    }
  };
  const vAve = [];
  for (let x = 8 + Math.floor(rand() * 6); x < cols - 4; x += 30 + Math.floor(rand() * 10)) vAve.push(x);
  const hAve = [];
  for (let y = 6 + Math.floor(rand() * 5); y < rows - 4; y += 24 + Math.floor(rand() * 8)) hAve.push(y);

  // the large park: the avenue superblock nearest a point east of the river
  const bounds = (list, max) => [-AVENUE_W, ...list, max];
  const vB = bounds(vAve, cols);
  const hB = bounds(hAve, rows);
  let park = null;
  let best = Infinity;
  for (let a = 0; a < vB.length - 1; a++) {
    for (let b = 0; b < hB.length - 1; b++) {
      const x0 = vB[a] + AVENUE_W;
      const x1 = vB[a + 1] - 1;
      const y0 = hB[b] + AVENUE_W;
      const y1 = hB[b + 1] - 1;
      if (x1 - x0 < 12 || y1 - y0 < 10) continue;
      let water = 0;
      for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) if (kind[at(x, y)] === K.WATER) water++;
      if (water > 0) continue;
      const d = Math.hypot((x0 + x1) / 2 - cols * (small ? 0.3 : 0.9), (y0 + y1) / 2 - rows * 0.34);
      if (d < best) {
        best = d;
        park = { x0, x1, y0, y1 };
      }
    }
  }
  const inPark = (x, y) => park && x >= park.x0 && x <= park.x1 && y >= park.y0 && y <= park.y1;

  // local streets first (avenues and drives overwrite them): lines with
  // segments left out, so blocks merge and some streets end
  const nodes = (list, lines) => [...list.flatMap((v) => [v, v + AVENUE_W - 1]), ...lines].sort((a, b) => a - b);
  const near = (v, list) => list.some((a) => v > a - 5 && v < a + AVENUE_W + 4);
  const vSt = [];
  for (let x = 3 + Math.floor(rand() * 4); x < cols - 2; x += 9 + Math.floor(rand() * 5)) if (!near(x, vAve)) vSt.push(x);
  const hSt = [];
  for (let y = 3 + Math.floor(rand() * 3); y < rows - 2; y += 7 + Math.floor(rand() * 4)) if (!near(y, hAve)) hSt.push(y);
  const streetLine = (horizontal, pos, li) => {
    const stops = [0, ...nodes(horizontal ? vAve : hAve, horizontal ? vSt : hSt), horizontal ? cols : rows];
    for (let s = 0; s < stops.length - 1; s++) {
      if (hash2(li, s, horizontal ? 31 : 37) > 0.84) continue; // a missing segment
      for (let k = stops[s]; k <= stops[s + 1]; k++) {
        const x = horizontal ? k : pos;
        const y = horizontal ? pos : k;
        if (!inside(x, y) || inPark(x, y)) continue;
        const i = at(x, y);
        if (kind[i] === K.LAND) kind[i] = K.STREET;
      }
    }
  };
  vSt.forEach((x, li) => streetLine(false, x, li));
  hSt.forEach((y, li) => streetLine(true, y, li));

  // one diagonal avenue on the west bank, ending at the river
  if (!small) {
    const x0 = cols * 0.16;
    for (let y = 0; y < rows; y++) {
      const xs = Math.round(x0 + y * 1.5);
      let stop = false;
      for (let d = 0; d < AVENUE_W; d++) {
        const x = xs + d;
        if (!inside(x, y)) continue;
        if (kind[at(x, y)] === K.WATER) {
          stop = true;
          break;
        }
        if (!inPark(x, y)) {
          kind[at(x, y)] = K.AVENUE;
          tone[at(x, y)] = 0;
        }
      }
      if (stop) break;
    }
  }
  vAve.forEach((x) => carve(false, x, AVENUE_W, K.AVENUE, 12));
  hAve.forEach((y) => carve(true, y, AVENUE_W, K.AVENUE, 24));

  // the railway: one gently bending line across the south of the city
  const rail = [];
  if (rows > 50) {
    let last = null;
    for (let x = 0; x < cols; x++) {
      const y = Math.round(rows * 0.84 - x * 0.09 + Math.sin(x * 0.035 + 0.6) * 3);
      const from = last === null ? y : Math.min(last, y);
      const to = last === null ? y : Math.max(last, y);
      const column = [];
      for (let k = from; k <= to; k++) column.push(k);
      if (last !== null && y < last) column.reverse();
      column.forEach((k) => {
        if (!inside(x, k)) return;
        const i = at(x, k);
        if (kind[i] === K.WATER || kind[i] === K.BRIDGE) {
          kind[i] = K.BRIDGE;
          tone[i] = 3;
        } else {
          kind[i] = K.RAIL;
          tone[i] = k === y ? 0 : 1;
        }
        rail.push(i);
      });
      last = y;
    }
  }

  // embankment drives along both banks, with a planted strip by the water
  let prev = null;
  for (let y = 0; y < rows; y++) {
    const cx = riverX(y);
    const w = riverHalf(y);
    const sides = [Math.round(cx - w) - 2, Math.round(cx + w) + 2];
    for (let s = 0; s < 2; s++) {
      const x = sides[s];
      const from = prev ? Math.min(prev[s], x) : x;
      const to = prev ? Math.max(prev[s], x) : x;
      for (let k = from; k <= to; k++) {
        if (!inside(k, y)) continue;
        const i = at(k, y);
        if (kind[i] === K.LAND) kind[i] = K.STREET;
      }
    }
    prev = sides;
  }
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const i = at(x, y);
      if (kind[i] !== K.LAND) continue;
      const wet = (dx, dy) => inside(x + dx, y + dy) && kind[at(x + dx, y + dy)] === K.WATER;
      if (wet(1, 0) || wet(-1, 0) || wet(0, 1) || wet(0, -1)) kind[i] = hash2(x, y, 3) < 0.45 ? K.TREE : K.GRASS;
    }
  }

  // ── blocks: connected land between the streets ─────────────────────────
  const block = new Int32Array(n).fill(-1);
  const blocks = [];
  const stack = [];
  for (let start = 0; start < n; start++) {
    if (kind[start] !== K.LAND || block[start] !== -1) continue;
    const id = blocks.length;
    const b = { id, cells: [], x0: cols, x1: 0, y0: rows, y1: 0, sx: 0, sy: 0 };
    stack.push(start);
    block[start] = id;
    while (stack.length) {
      const i = stack.pop();
      const x = i % cols;
      const y = (i / cols) | 0;
      b.cells.push(i);
      b.sx += x;
      b.sy += y;
      if (x < b.x0) b.x0 = x;
      if (x > b.x1) b.x1 = x;
      if (y < b.y0) b.y0 = y;
      if (y > b.y1) b.y1 = y;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inside(nx, ny)) continue;
        const j = at(nx, ny);
        if (kind[j] === K.LAND && block[j] === -1) {
          block[j] = id;
          stack.push(j);
        }
      }
    }
    blocks.push(b);
  }

  const core = { x: riverX(rows * 0.45) - (small ? 10 : 20), y: rows * 0.45 };
  const reach = Math.max(40, Math.min(cols, rows * 1.5));
  // a cell can be built on when its whole neighbourhood is the same block:
  // that leaves a one-cell pavement along every street
  const own = (x, y, id) => inside(x, y) && block[at(x, y)] === id;
  const buildable = (x, y, id) => own(x, y, id) && own(x + 1, y, id) && own(x - 1, y, id) && own(x, y + 1, id) && own(x, y - 1, id);
  const deep = (x, y, id) => buildable(x, y, id) && buildable(x + 2, y, id) && buildable(x - 2, y, id) && buildable(x, y + 2, id) && buildable(x, y - 2, id);
  const put = (x, y, id, k, t = 0) => {
    if (!buildable(x, y, id)) return;
    kind[at(x, y)] = k;
    tone[at(x, y)] = t;
  };
  const rect = (b, x0, y0, x1, y1, k, t) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, b.id, k, t);
  };

  // towers and big footprints: the block is cut into a few pieces
  const fillCore = (b, x0, y0, x1, y1, depth = 0) => {
    const w = x1 - x0 + 1;
    const h = y1 - y0 + 1;
    if (w < 2 || h < 2) return;
    const r = hash2(x0 + depth, y0, b.id);
    if ((w > 8 || h > 7) && depth < 3) {
      if (w * 0.8 >= h) {
        const cut = x0 + 3 + Math.floor(r * (w - 6));
        fillCore(b, x0, y0, cut - 1, y1, depth + 1);
        fillCore(b, cut + 1, y0, x1, y1, depth + 1);
      } else {
        const cut = y0 + 2 + Math.floor(r * (h - 4));
        fillCore(b, x0, y0, x1, cut - 1, depth + 1);
        fillCore(b, x0, cut + 1, x1, y1, depth + 1);
      }
      return;
    }
    const t = r < 0.42 ? 3 : 2;
    rect(b, x0, y0, x1, y1, K.BUILDING, t);
    if (w >= 6 && h >= 5 && hash2(x0, y1, 5) < 0.45) rect(b, x0 + 2, y0 + 2, x1 - 2, y1 - 2, K.YARD, 0); // a courtyard
  };

  // a perimeter block: a ring of buildings round a planted courtyard
  const fillRing = (b) => {
    const px = 5 + Math.floor(hash2(b.id, 1, 7) * 3);
    const py = 4 + Math.floor(hash2(b.id, 2, 7) * 3);
    for (const i of b.cells) {
      const x = i % cols;
      const y = (i / cols) | 0;
      if (!buildable(x, y, b.id)) continue;
      if (deep(x, y, b.id)) {
        kind[i] = hash2(x, y, 9) < 0.22 ? K.TREE : K.YARD;
        continue;
      }
      const gap = (x - b.x0) % px === px - 1 || (y - b.y0) % py === py - 1;
      if (gap) continue;
      kind[i] = K.BUILDING;
      tone[i] = hash2(Math.floor((x - b.x0) / px), Math.floor((y - b.y0) / py), b.id) < 0.35 ? 2 : 1;
    }
  };

  // rows of houses with back gardens; now and then a vacant lot
  const fillHouses = (b) => {
    const rowsOf = [];
    for (let y = b.y0 + 1; y + 1 <= b.y1 - 1; y += 4) rowsOf.push(y);
    rowsOf.forEach((y, ri) => {
      let x = b.x0 + 1 + Math.floor(hash2(b.id, ri, 13) * 2);
      while (x <= b.x1 - 1) {
        const w = hash2(x, y, 15) < 0.4 ? 3 : 2;
        const empty = hash2(x, y, 17) < 0.07;
        rect(b, x, y, x + w - 1, y + 1, empty ? K.LOT : K.BUILDING, 0);
        x += w + 1;
      }
    });
    for (const i of b.cells) {
      if (kind[i] !== K.LAND) continue;
      const x = i % cols;
      const y = (i / cols) | 0;
      if (buildable(x, y, b.id)) kind[i] = hash2(x, y, 19) < 0.14 ? K.TREE : K.YARD;
    }
  };

  // long sheds with yards between them
  const fillSheds = (b) => {
    for (let y = b.y0 + 1; y <= b.y1 - 1; y += 5) rect(b, b.x0 + 1, y, b.x1 - 1, Math.min(y + 2, b.y1 - 1), K.BUILDING, 4);
  };

  const fillPark = (b, big) => {
    const cx = b.sx / b.cells.length;
    const cy = b.sy / b.cells.length;
    const rx = (b.x1 - b.x0) * 0.16;
    const ry = (b.y1 - b.y0) * 0.14;
    for (const i of b.cells) {
      const x = i % cols;
      const y = (i / cols) | 0;
      const pond = big && ((x - cx - rx * 1.4) / rx) ** 2 + ((y - cy + ry) / ry) ** 2 < 1;
      const onPath = big && (Math.abs(x - cx - (y - cy) * 1.4) < 0.8 || Math.abs(x - cx + (y - cy) * 1.4) < 0.8);
      if (pond) {
        kind[i] = K.WATER;
        tone[i] = 1;
      } else if (onPath) kind[i] = K.PATH;
      else kind[i] = fbm(x * 0.17, y * 0.17, 2, 5) > 0.56 || hash2(x, y, 21) < 0.04 ? K.TREE : K.GRASS;
    }
  };

  blocks.forEach((b) => {
    const count = b.cells.length;
    const cx = b.sx / count;
    const cy = b.sy / count;
    const r1 = hash2(b.id, 3, seed);
    const r2 = hash2(b.id, 5, seed);
    if (count < 6) {
      for (const i of b.cells) kind[i] = K.PLAZA;
      return;
    }
    if (inPark(Math.round(cx), Math.round(cy))) return fillPark(b, true);
    const d = Math.hypot(cx - core.x, (cy - core.y) * 1.3) / reach + (r1 - 0.5) * 0.08;
    const riverside = Math.abs(cx - riverX(cy)) < 16;
    if (r2 < 0.05) return fillPark(b, false); // a pocket park
    if (d < 0.17) {
      if (r2 > 0.95) {
        for (const i of b.cells) kind[i] = K.PLAZA;
        return;
      }
      return fillCore(b, b.x0 + 1, b.y0 + 1, b.x1 - 1, b.y1 - 1);
    }
    if (riverside && cy > rows * 0.62 && r1 < 0.7) return fillSheds(b);
    if (r2 > 0.9) {
      for (const i of b.cells) if (buildable(i % cols, (i / cols) | 0, b.id)) kind[i] = K.LOT; // a whole vacant block
      return;
    }
    if (d < 0.36) {
      const w = b.x1 - b.x0 + 1;
      const h = b.y1 - b.y0 + 1;
      return w >= 8 && h >= 7 ? fillRing(b) : fillCore(b, b.x0 + 1, b.y0 + 1, b.x1 - 1, b.y1 - 1, 1);
    }
    return fillHouses(b);
  });

  // a few vacant sites start out planted
  const seen = new Uint8Array(n);
  for (let start = 0; start < n; start++) {
    if (kind[start] !== K.LOT || seen[start]) continue;
    const cells = [];
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop();
      cells.push(i);
      const x = i % cols;
      const y = (i / cols) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!inside(x + dx, y + dy)) continue;
        const j = at(x + dx, y + dy);
        if (kind[j] === K.LOT && !seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (hash2(start, 7, seed) < 0.3) for (const i of cells) kind[i] = K.GI;
  }

  // taller buildings throw a short shadow to the south-east
  const tall = (x, y, min) => inside(x, y) && kind[at(x, y)] === K.BUILDING && tone[at(x, y)] >= min && tone[at(x, y)] !== 4;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const k = kind[at(x, y)];
      if (k === K.BUILDING || k === K.WATER || k === K.BRIDGE || k === K.RAIL) continue;
      if (tall(x - 1, y - 1, 2) || tall(x - 2, y - 2, 3)) shade[at(x, y)] = 1;
    }
  }

  // where traffic runs: the centre lines of the avenues
  const lanes = [...hAve.map((y) => ({ horizontal: true, pos: y + 1 })), ...vAve.map((x) => ({ horizontal: false, pos: x + 1 }))];

  return { cols, rows, kind, tone, shade, lanes, rail };
}
