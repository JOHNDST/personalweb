// The three models behind the tree game, on the district's cell grid.
//
//  heat    Surface temperature on a summer afternoon: each kind of ground
//          has its own, buildings and trees shade the cells beside them,
//          and the cool air trees give off drifts downwind (advected along
//          a wind field that flows around the buildings).
//  water   A 25 mm storm: each cell sheds a share of its rain (most from
//          roofs and paving, little from yards and under canopies), the
//          water runs downhill cell to cell (roofs through a downspout),
//          yards and tree pits soak some of it up on the way, and what is
//          left leaves the district through the drains.
//  access  How close homes are to trees: each group of trees draws people
//          from a walking distance that grows with the group's size, and
//          a building scores what its best doorstep does (0 to 1); the
//          district's figure is that score averaged over its residents.

import { BUILDING, CELL_M, N, PARKING, PLAZA, ROAD, WALK, YARD, idx } from "./district";

const AREA = CELL_M * CELL_M; // m² per cell
const N8 = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];
const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const inside = (x, y) => x >= 0 && y >= 0 && x < N && y < N;

// heat (°C) and runoff coefficients, by ground kind:
// road, sidewalk, plaza, parking, yard, roof
const SURFACE_T = [38, 35, 36, 38.5, 31.5, 34];
const RUNOFF_C = [0.9, 0.85, 0.85, 0.9, 0.3, 0.95];
const PEDESTRIAN = (k) => k === WALK || k === PLAZA || k === PARKING;

/**
 * Wind over the district: a steady breeze from `deg` (0 = from the left
 * edge, clockwise) made to flow around the buildings, by projecting it to
 * a divergence-free field with the buildings as walls (a few hundred
 * Jacobi sweeps on the grid; open edges let air in and out).
 */
function windField(kind, deg) {
  const n = N * N;
  const a = (deg * Math.PI) / 180;
  const wx = Math.cos(a);
  const wy = Math.sin(a);
  const solid = (x, y) => inside(x, y) && kind[idx(x, y)] === BUILDING;
  const u = new Float32Array(n);
  const v = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (kind[i] === BUILDING) continue;
    u[i] = wx;
    v[i] = wy;
  }
  const vel = (arr, x, y) => (!inside(x, y) ? (arr === u ? wx : wy) : solid(x, y) ? 0 : arr[idx(x, y)]);
  const div = new Float32Array(n);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y);
      if (kind[i] === BUILDING) continue;
      div[i] = (vel(u, x + 1, y) - vel(u, x - 1, y) + vel(v, x, y + 1) - vel(v, x, y - 1)) / 2;
    }
  }
  let p = new Float32Array(n);
  let q = new Float32Array(n);
  const pAt = (arr, x, y, self) => (!inside(x, y) ? 0 : solid(x, y) ? self : arr[idx(x, y)]);
  for (let k = 0; k < 160; k++) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = idx(x, y);
        if (kind[i] === BUILDING) continue;
        const s = p[i];
        q[i] = (pAt(p, x + 1, y, s) + pAt(p, x - 1, y, s) + pAt(p, x, y + 1, s) + pAt(p, x, y - 1, s) - div[i]) / 4;
      }
    }
    [p, q] = [q, p];
  }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y);
      if (kind[i] === BUILDING) continue;
      const s = p[i];
      u[i] -= (pAt(p, x + 1, y, s) - pAt(p, x - 1, y, s)) / 2;
      v[i] -= (pAt(p, x, y + 1, s) - pAt(p, x, y - 1, s)) / 2;
    }
  }
  return { u, v, wx, wy };
}

/** Bilinear sample of a cell field at a point in cell units (cell centres at +0.5). */
export function sample(field, px, py, zeroAt) {
  const x = px - 0.5;
  const y = py - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  let total = 0;
  let weight = 0;
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 2; i++) {
      const cx = x0 + i;
      const cy = y0 + j;
      if (!inside(cx, cy)) continue;
      const c = idx(cx, cy);
      if (zeroAt && zeroAt[c] === BUILDING) continue;
      const w = (i ? fx : 1 - fx) * (j ? fy : 1 - fy);
      total += field[c] * w;
      weight += w;
    }
  }
  return weight > 0 ? total / weight : 0;
}

/** What depends only on the district and the wind: routing, shade, wind. */
export function prepare(district, windDeg) {
  const { kind, buildings, elev } = district;
  const n = N * N;

  // water: each open cell drains to its steepest lower neighbour; a cell
  // with none (the district's edge or a dip) drains into the sewer
  const down = new Int32Array(n).fill(-1);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y);
      if (kind[i] === BUILDING) continue;
      let best = 0;
      N8.forEach(([dx, dy, d]) => {
        const xx = x + dx;
        const yy = y + dy;
        if (!inside(xx, yy)) return;
        const j = idx(xx, yy);
        if (kind[j] === BUILDING) return;
        const drop = (elev[i] - elev[j]) / d;
        if (drop > best) {
          best = drop;
          down[i] = j;
        }
      });
    }
  }
  const order = [];
  for (let i = 0; i < n; i++) if (kind[i] !== BUILDING) order.push(i);
  order.sort((a, b) => elev[b] - elev[a]);

  // roofs drain through a downspout on the building's lowest side
  const spout = buildings.map((b) => {
    let best = -1;
    for (let y = b.y0 - 1; y <= b.y0 + b.d; y++) {
      for (let x = b.x0 - 1; x <= b.x0 + b.w; x++) {
        const side = (x === b.x0 - 1 || x === b.x0 + b.w) !== (y === b.y0 - 1 || y === b.y0 + b.d);
        if (!side || !inside(x, y)) continue;
        const j = idx(x, y);
        if (kind[j] === BUILDING) continue;
        if (best < 0 || elev[j] < elev[best]) best = j;
      }
    }
    return best;
  });

  // shade from the buildings: the sun stands 45° up, towards the top left
  const shade = new Float32Array(n);
  const heightAt = (x, y) => {
    if (!inside(x, y)) return 0;
    const b = district.bldgAt[idx(x, y)];
    return b < 0 ? 0 : buildings[b].floors * 3.3;
  };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y);
      if (kind[i] === BUILDING) continue;
      for (let k = 1; k <= 12; k++) {
        if (heightAt(x - k, y - k) >= k * CELL_M * Math.SQRT2) {
          shade[i] = 1;
          break;
        }
        if (heightAt(x - k, y - k + 1) >= k * CELL_M * Math.SQRT2 || heightAt(x - k + 1, y - k) >= k * CELL_M * Math.SQRT2) {
          shade[i] = Math.max(shade[i], 0.5);
        }
      }
    }
  }

  const wind = windField(kind, windDeg);

  // the cool-air step, laid out once: for each open cell, the four cells
  // (and weights) its upwind point falls between, and its open neighbours
  const back = new Int32Array(n * 4).fill(-1);
  const backW = new Float32Array(n * 4);
  const around = new Int32Array(n * 4).fill(-1);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = idx(x, y);
      if (kind[i] === BUILDING) continue;
      const speed = Math.hypot(wind.u[i], wind.v[i]) || 1;
      const step = Math.min(1, speed) / speed;
      const px = x - wind.u[i] * step;
      const py = y - wind.v[i] * step;
      const x0 = Math.floor(px);
      const y0 = Math.floor(py);
      const fx = px - x0;
      const fy = py - y0;
      let k = 0;
      let total = 0;
      for (let j = 0; j < 2; j++) {
        for (let m = 0; m < 2; m++) {
          const cx = x0 + m;
          const cy = y0 + j;
          if (!inside(cx, cy) || kind[idx(cx, cy)] === BUILDING) continue;
          const w = (m ? fx : 1 - fx) * (j ? fy : 1 - fy);
          back[i * 4 + k] = idx(cx, cy);
          backW[i * 4 + k] = w;
          total += w;
          k++;
        }
      }
      for (let m = 0; m < k; m++) backW[i * 4 + m] /= total || 1;
      let a = 0;
      N4.forEach(([dx, dy]) => {
        const xx = x + dx;
        const yy = y + dy;
        if (inside(xx, yy) && kind[idx(xx, yy)] !== BUILDING) around[i * 4 + a++] = idx(xx, yy);
      });
    }
  }

  // residents and their doorsteps (the open cells beside each building)
  const doors = buildings.map((b) => {
    const list = [];
    for (let y = b.y0; y < b.y0 + b.d; y++) {
      for (let x = b.x0; x < b.x0 + b.w; x++) {
        N4.forEach(([dx, dy]) => {
          const xx = x + dx;
          const yy = y + dy;
          if (inside(xx, yy) && kind[idx(xx, yy)] !== BUILDING) list.push(idx(xx, yy));
        });
      }
    }
    return [...new Set(list)];
  });
  const residents = buildings.reduce((s, b) => s + b.residents, 0);

  return { down, order, spout, shade, wind, back, backW, around, doors, residents };
}

/** Groups of trees (touching, diagonals included), as lists of cells. */
function treeGroups(trees) {
  const left = new Set(trees.keys());
  const groups = [];
  left.forEach((start) => {
    if (!left.has(start)) return;
    left.delete(start);
    const group = [start];
    for (let k = 0; k < group.length; k++) {
      const c = group[k];
      const x = c % N;
      const y = (c - x) / N;
      N8.forEach(([dx, dy]) => {
        const xx = x + dx;
        const yy = y + dy;
        if (!inside(xx, yy)) return;
        const j = idx(xx, yy);
        if (left.has(j)) {
          left.delete(j);
          group.push(j);
        }
      });
    }
    groups.push(group);
  });
  return groups;
}

/**
 * Walking distance (in cells) from a set of cells over open ground,
 * crossing a street costing half again as much. Dial's algorithm on
 * doubled integer costs.
 */
function walkDistance(kind, from, limit) {
  const n = N * N;
  const dist = new Int32Array(n).fill(0x7fffffff);
  const buckets = [[]];
  from.forEach((c) => {
    dist[c] = 0;
    buckets[0].push(c);
  });
  const max = limit * 2;
  for (let d = 0; d <= max; d++) {
    const bucket = buckets[d];
    if (!bucket) continue;
    for (let k = 0; k < bucket.length; k++) {
      const c = bucket[k];
      if (dist[c] !== d) continue;
      const x = c % N;
      const y = (c - x) / N;
      for (let m = 0; m < 4; m++) {
        const xx = x + N4[m][0];
        const yy = y + N4[m][1];
        if (!inside(xx, yy)) continue;
        const j = idx(xx, yy);
        if (kind[j] === BUILDING) continue;
        const nd = d + (kind[j] === ROAD ? 3 : 2);
        if (nd < dist[j] && nd <= max) {
          dist[j] = nd;
          (buckets[nd] || (buckets[nd] = [])).push(j);
        }
      }
    }
  }
  return dist; // doubled cells
}

/**
 * Runs the three models for the trees in `trees` (cell -> maturity 0..1).
 * `params`: { rain (mm) }.
 */
export function simulate(district, prep, trees, params) {
  const { kind, buildings } = district;
  const { down, order, spout, shade, back, backW, around, doors } = prep;
  const n = N * N;

  // canopy: a tree covers its own cell; grown, it shades its neighbours too
  const canopy = new Float32Array(n);
  const source = new Float32Array(n);
  const soak = new Float32Array(n);
  trees.forEach((m, c) => {
    canopy[c] = Math.max(canopy[c], m);
    source[c] += m;
    soak[c] = Math.max(soak[c], 0.6 * m);
    const spread = Math.max(0, (m - 0.3) / 0.7) * 0.5;
    if (spread <= 0) return;
    const x = c % N;
    const y = (c - x) / N;
    N8.forEach(([dx, dy]) => {
      const xx = x + dx;
      const yy = y + dy;
      if (!inside(xx, yy)) return;
      const j = idx(xx, yy);
      if (kind[j] !== BUILDING) canopy[j] = Math.max(canopy[j], spread);
    });
  });

  // ── heat ──
  // cool air: what the trees give off, carried downwind with some spreading
  let cool = new Float32Array(n);
  let next = new Float32Array(n);
  for (let k = 0; k < 28; k++) {
    for (let i = 0; i < n; i++) {
      if (kind[i] === BUILDING) continue;
      const o = i * 4;
      let up = 0;
      for (let m = 0; m < 4 && back[o + m] >= 0; m++) up += backW[o + m] * cool[back[o + m]];
      let sum = 0;
      let count = 0;
      for (let m = 0; m < 4 && around[o + m] >= 0; m++) {
        sum += cool[around[o + m]];
        count++;
      }
      next[i] = source[i] + 0.86 * (0.8 * up + 0.2 * (count ? sum / count : 0));
    }
    [cool, next] = [next, cool];
  }
  const temp = new Float32Array(n);
  let street = 0;
  let streetCells = 0;
  for (let i = 0; i < n; i++) {
    const k = kind[i];
    const air = 2.2 * (1 - Math.exp(-0.8 * cool[i]));
    temp[i] = SURFACE_T[k] - (k === BUILDING ? 0 : 6 * shade[i]) - 8 * canopy[i] - air;
    if (PEDESTRIAN(k)) {
      street += temp[i];
      streetCells++;
    }
  }

  // ── water ──
  const rain = (params.rain / 1000) * AREA; // m³ falling on a cell
  const gen = new Float32Array(n);
  const absorb = new Float32Array(n);
  const flow = new Float32Array(n);
  const inflow = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    gen[i] = rain * RUNOFF_C[kind[i]] * (1 - 0.35 * canopy[i]);
    absorb[i] = Math.min(0.9, (kind[i] === YARD ? 0.35 : 0) + soak[i]);
  }
  buildings.forEach((b, bi) => {
    if (spout[bi] < 0) return;
    let roof = 0;
    for (let y = b.y0; y < b.y0 + b.d; y++) for (let x = b.x0; x < b.x0 + b.w; x++) roof += gen[idx(x, y)];
    inflow[spout[bi]] += roof;
  });
  let out = 0;
  order.forEach((i) => {
    const q = (gen[i] + inflow[i]) * (1 - absorb[i]);
    flow[i] = gen[i] + inflow[i];
    if (down[i] >= 0) inflow[down[i]] += q;
    else out += q;
  });

  // ── access ──
  const access = new Float32Array(n);
  treeGroups(trees).forEach((group) => {
    const size = group.reduce((s, c) => s + trees.get(c), 0); // grown trees count fully
    const pull = Math.min(1, 0.45 + 0.11 * size);
    const reach = 7 + 3 * Math.sqrt(size);
    const dist = walkDistance(kind, group, Math.ceil(reach));
    for (let i = 0; i < n; i++) {
      if (dist[i] === 0x7fffffff) continue;
      const s = pull * Math.max(0, 1 - dist[i] / 2 / reach);
      if (s > access[i]) access[i] = s;
    }
  });
  const buildingAccess = buildings.map((b, bi) => doors[bi].reduce((m, c) => Math.max(m, access[c]), 0));
  // how near trees the residents live, on average (each building's doorstep score)
  let near = 0;
  buildings.forEach((b, bi) => {
    near += b.residents * buildingAccess[bi];
  });

  return {
    temp,
    streetTemp: streetCells ? street / streetCells : 0,
    cool,
    gen,
    absorb,
    flow,
    runoff: out,
    access,
    buildingAccess,
    near: prep.residents ? near / prep.residents : 0,
  };
}
