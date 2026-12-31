import { clamp, mulberry32 } from "./utils";

// ── dominance (all objectives minimised) ────────────────────────────────

export function dominates(a, b) {
  let strictlyBetter = false;
  for (let k = 0; k < a.length; k++) {
    if (a[k] > b[k]) return false;
    if (a[k] < b[k]) strictlyBetter = true;
  }
  return strictlyBetter;
}

/** Fast non-dominated sort (Deb et al., 2002). Ranks start at 1. */
export function fastNonDominatedSort(objs) {
  const n = objs.length;
  const dominated = Array.from({ length: n }, () => []);
  const count = new Int32Array(n);
  const rank = new Int32Array(n);
  const fronts = [[]];
  for (let p = 0; p < n; p++) {
    for (let q = 0; q < n; q++) {
      if (p === q) continue;
      if (dominates(objs[p], objs[q])) dominated[p].push(q);
      else if (dominates(objs[q], objs[p])) count[p]++;
    }
    if (count[p] === 0) {
      rank[p] = 1;
      fronts[0].push(p);
    }
  }
  let i = 0;
  while (fronts[i].length) {
    const next = [];
    for (const p of fronts[i]) {
      for (const q of dominated[p]) {
        count[q]--;
        if (count[q] === 0) {
          rank[q] = i + 2;
          next.push(q);
        }
      }
    }
    i++;
    fronts.push(next);
  }
  fronts.pop();
  return { fronts, rank };
}

export function crowdingDistance(objs, front) {
  const dist = new Map(front.map((i) => [i, 0]));
  if (front.length === 0) return dist;
  const m = objs[front[0]].length;
  for (let k = 0; k < m; k++) {
    const sorted = [...front].sort((a, b) => objs[a][k] - objs[b][k]);
    const lo = objs[sorted[0]][k];
    const hi = objs[sorted[sorted.length - 1]][k];
    dist.set(sorted[0], Infinity);
    dist.set(sorted[sorted.length - 1], Infinity);
    if (hi - lo < 1e-12) continue;
    for (let j = 1; j < sorted.length - 1; j++) {
      const id = sorted[j];
      dist.set(id, dist.get(id) + (objs[sorted[j + 1]][k] - objs[sorted[j - 1]][k]) / (hi - lo));
    }
  }
  return dist;
}

// ── toy spatial problem: green infrastructure on a 6 x 6 site ───────────
//
// Decision variables: one bit per cell (1 = build GI there).
// Spatial constraint: six cells are existing buildings and stay 0.
// Numerical constraint: at most MAX_GI cells (repaired, not penalised).
// Objectives, all minimised:
//   f1  cost            share of the site's land-value budget spent
//   f2  outlet runoff   share of baseline runoff still leaving the site,
//                       routed cell to cell along a D8-style drainage tree;
//                       each GI cell captures part of what reaches it, up
//                       to a fixed capacity
//   f3  habitat deficit 1 - habitat value / maximum, where habitat value
//                       rewards suitable cells and adjacent GI pairs

export const SITE_N = 6;
export const MAX_GI = 16;
const CAPTURE = 0.6;
const CAPACITY = 0.9;
const ADJACENCY = 0.2;

export function makeSite(seed) {
  const rnd = mulberry32(seed);
  const N = SITE_N;
  const cells = [];
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const toCore = Math.hypot(r - 3.4, c - 3.4) / 4.6;
      cells.push({
        i: r * N + c,
        r,
        c,
        elev: (N - 1 - r) * 1.0 + (N - 1 - c) * 0.8 + rnd() * 0.6,
        gen: 0.35 + 0.65 * clamp(1 - toCore + (rnd() - 0.5) * 0.3, 0, 1),
        cost: 0.6 + 0.8 * clamp(1 - toCore * 0.9 + (rnd() - 0.5) * 0.35, 0, 1),
        hab: clamp(1 - Math.hypot(r, c) / 6.5 + (rnd() - 0.5) * 0.25, 0.05, 1),
        blocked: false,
        to: -1,
      });
    }
  }
  let placed = 0;
  while (placed < 6) {
    const i = Math.floor(rnd() * N * N);
    if (i === N * N - 1 || cells[i].blocked) continue;
    cells[i].blocked = true;
    placed++;
  }
  cells.forEach((cell) => {
    const right = cell.c < N - 1 ? cells[cell.i + 1] : null;
    const down = cell.r < N - 1 ? cells[cell.i + N] : null;
    if (right && down) cell.to = right.elev < down.elev ? right.i : down.i;
    else if (right) cell.to = right.i;
    else if (down) cell.to = down.i;
  });
  // Every drain step moves one row down or one column right, so sorting by
  // r + c processes each cell after everything upstream of it.
  const order = cells.map((c) => c.i).sort((a, b) => cells[a].r + cells[a].c - (cells[b].r + cells[b].c));
  const allowed = cells.filter((c) => !c.blocked).map((c) => c.i);
  const site = { N, cells, order, allowed, blocked: cells.filter((c) => c.blocked).map((c) => c.i) };
  site.baseline = cells.reduce((s, c) => s + c.gen, 0);
  site.costAll = allowed.reduce((s, i) => s + cells[i].cost, 0);
  const all = new Uint8Array(N * N);
  allowed.forEach((i) => { all[i] = 1; });
  site.habMax = habitatValue(site, all);
  site.bounds = displayBounds(site);
  return site;
}

function outletRunoff(site, genes) {
  const acc = new Float64Array(site.N * site.N);
  let outlet = 0;
  for (const i of site.order) {
    const cell = site.cells[i];
    let q = acc[i] + cell.gen;
    if (genes[i]) q -= Math.min(q * CAPTURE, CAPACITY);
    if (cell.to >= 0) acc[cell.to] += q;
    else outlet += q;
  }
  return outlet;
}

/** Flow reaching each cell (after upstream capture), for the plan inset. */
export function flowField(site, genes) {
  const acc = new Float64Array(site.N * site.N);
  const through = new Float64Array(site.N * site.N);
  for (const i of site.order) {
    const cell = site.cells[i];
    let q = acc[i] + cell.gen;
    through[i] = q;
    if (genes[i]) q -= Math.min(q * CAPTURE, CAPACITY);
    if (cell.to >= 0) acc[cell.to] += q;
  }
  return through;
}

function habitatValue(site, genes) {
  const N = site.N;
  let h = 0;
  for (let i = 0; i < N * N; i++) {
    if (!genes[i]) continue;
    h += site.cells[i].hab;
    const c = i % N;
    if (c < N - 1 && genes[i + 1]) h += ADJACENCY;
    if (i + N < N * N && genes[i + N]) h += ADJACENCY;
  }
  return h;
}

export function evaluate(site, genes) {
  let cost = 0;
  for (let i = 0; i < genes.length; i++) if (genes[i]) cost += site.cells[i].cost;
  return [
    cost / site.costAll,
    outletRunoff(site, genes) / site.baseline,
    1 - habitatValue(site, genes) / site.habMax,
  ];
}

// Display box for the objective space: from greedy single-objective optima
// (a little below them) up to the do-nothing plan.
function displayBounds(site) {
  const greedy = (k) => {
    const g = new Uint8Array(site.N * site.N);
    let best = evaluate(site, g)[k];
    for (let step = 0; step < MAX_GI; step++) {
      let pick = -1;
      for (const i of site.allowed) {
        if (g[i]) continue;
        g[i] = 1;
        const v = evaluate(site, g)[k];
        g[i] = 0;
        if (v < best - 1e-9) {
          best = v;
          pick = i;
        }
      }
      if (pick < 0) break;
      g[pick] = 1;
    }
    return best;
  };
  const priciest = [...site.allowed]
    .map((i) => site.cells[i].cost)
    .sort((a, b) => b - a)
    .slice(0, MAX_GI)
    .reduce((s, v) => s + v, 0);
  return [
    [0, priciest / site.costAll],
    [greedy(1) * 0.94, 1],
    [greedy(2) * 0.94, 1],
  ];
}

export const normalise = (site, f) =>
  f.map((v, k) => clamp((v - site.bounds[k][0]) / (site.bounds[k][1] - site.bounds[k][0]), -0.05, 1.05));

// ── NSGA-II ─────────────────────────────────────────────────────────────

const geneKey = (g) => g.join("");

export class Nsga2 {
  constructor(site, { popSize = 60, seed = 1 } = {}) {
    this.site = site;
    this.popSize = popSize;
    this.rnd = mulberry32(seed);
    this.nextId = 1;
    this.gen = 0;
    this.pop = [];
    this.offspring = [];
    this.pm = 1.4 / (site.N * site.N);
  }

  repair(g) {
    this.site.blocked.forEach((i) => { g[i] = 0; });
    const on = [];
    for (let i = 0; i < g.length; i++) if (g[i]) on.push(i);
    while (on.length > MAX_GI) {
      const k = Math.floor(this.rnd() * on.length);
      g[on[k]] = 0;
      on.splice(k, 1);
    }
    return g;
  }

  randomGenes() {
    const g = new Uint8Array(this.site.N * this.site.N);
    this.site.allowed.forEach((i) => { g[i] = this.rnd() < 0.12 ? 1 : 0; });
    return this.repair(g);
  }

  make(genes, parents = null) {
    return { id: this.nextId++, genes, f: evaluate(this.site, genes), parents, rank: 0, crowd: 0 };
  }

  rank(list) {
    const objs = list.map((p) => p.f);
    const { fronts, rank } = fastNonDominatedSort(objs);
    list.forEach((p, i) => { p.rank = rank[i]; });
    fronts.forEach((front) => {
      const cd = crowdingDistance(objs, front);
      front.forEach((i) => { list[i].crowd = cd.get(i); });
    });
  }

  // Sparse, distinct starting plans: the run then visibly spreads out from
  // the do-nothing corner instead of starting half-converged.
  init() {
    this.gen = 0;
    this.pop = [];
    const seen = new Set();
    let guard = 0;
    while (this.pop.length < this.popSize && guard++ < this.popSize * 40) {
      const g = this.randomGenes();
      const key = geneKey(g);
      if (seen.has(key)) continue;
      seen.add(key);
      this.pop.push(this.make(g));
    }
    this.rank(this.pop);
    return this.pop;
  }

  /** Ranks over parents + offspring, i.e. what survival is decided on. */
  combinedRanks() {
    const all = this.pop.concat(this.offspring);
    const { rank } = fastNonDominatedSort(all.map((p) => p.f));
    const out = new Map();
    all.forEach((p, i) => out.set(p.id, rank[i]));
    return out;
  }

  // Binary tournament on (rank, crowding distance).
  pickParent() {
    const a = this.pop[Math.floor(this.rnd() * this.pop.length)];
    const b = this.pop[Math.floor(this.rnd() * this.pop.length)];
    if (a.rank !== b.rank) return a.rank < b.rank ? a : b;
    return a.crowd >= b.crowd ? a : b;
  }

  breed() {
    const kids = [];
    const seen = new Set(this.pop.map((p) => geneKey(p.genes)));
    let guard = 0;
    while (kids.length < this.popSize && guard++ < this.popSize * 8) {
      const p1 = this.pickParent();
      const p2 = this.pickParent();
      const c1 = p1.genes.slice();
      const c2 = p2.genes.slice();
      if (this.rnd() < 0.9) {
        for (let i = 0; i < c1.length; i++) {
          if (this.rnd() < 0.5) {
            const t = c1[i];
            c1[i] = c2[i];
            c2[i] = t;
          }
        }
      }
      for (const c of [c1, c2]) {
        for (let i = 0; i < c.length; i++) if (this.rnd() < this.pm) c[i] ^= 1;
        this.repair(c);
        const key = geneKey(c);
        if (seen.has(key) || kids.length >= this.popSize) continue;
        seen.add(key);
        kids.push(this.make(c, [p1.id, p2.id]));
      }
    }
    this.offspring = kids;
    return kids;
  }

  // Elitist survival: fill by front, break the last front by crowding.
  survive() {
    const all = this.pop.concat(this.offspring);
    const objs = all.map((p) => p.f);
    const { fronts } = fastNonDominatedSort(objs);
    const next = [];
    for (const front of fronts) {
      if (next.length + front.length <= this.popSize) {
        front.forEach((i) => next.push(all[i]));
      } else {
        const cd = crowdingDistance(objs, front);
        [...front]
          .sort((a, b) => cd.get(b) - cd.get(a))
          .slice(0, this.popSize - next.length)
          .forEach((i) => next.push(all[i]));
      }
      if (next.length >= this.popSize) break;
    }
    const keep = new Set(next.map((p) => p.id));
    const dead = all.filter((p) => !keep.has(p.id));
    this.pop = next;
    this.offspring = [];
    this.gen++;
    this.rank(this.pop);
    return { survivors: next, dead };
  }

  front() {
    return this.pop.filter((p) => p.rank === 1);
  }
}

// Monte Carlo hypervolume of the first front in the normalised display box,
// against the reference point (1, 1, 1). Fixed samples keep it stable.
const HV_SAMPLES = (() => {
  const rnd = mulberry32(90210);
  return Array.from({ length: 2500 }, () => [rnd(), rnd(), rnd()]);
})();

export function hypervolume(site, front) {
  if (front.length === 0) return 0;
  const pts = front.map((p) => normalise(site, p.f));
  let hit = 0;
  for (const s of HV_SAMPLES) {
    for (const p of pts) {
      if (p[0] <= s[0] && p[1] <= s[1] && p[2] <= s[2]) {
        hit++;
        break;
      }
    }
  }
  return hit / HV_SAMPLES.length;
}
