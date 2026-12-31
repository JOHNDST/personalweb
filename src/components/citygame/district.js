// The city district of the tree game: three by three blocks between
// streets, generated from a seed on a grid of square cells (about 5 m
// across). It holds everything that stays put during a game (ground,
// buildings, elevation, the trees already there); the trees a visitor
// plants are kept by the game.

export const N = 32; // cells across the district
const STREET = 2; // road cells between blocks
const BLOCK = 8; // a block, its sidewalk ring included
const LOT = BLOCK - 2; // the lot inside the sidewalks
export const CELL_M = 5; // metres per cell
/** The first cell of each street, along either axis (streets are STREET cells wide). */
export const STREETS = [0, 1, 2, 3].map((k) => k * (BLOCK + STREET));
export const STREET_W = STREET;

export const ROAD = 0;
export const WALK = 1;
export const PLAZA = 2;
export const PARKING = 3;
export const YARD = 4;
export const BUILDING = 5;

export const KIND_NAMES = ["Street", "Sidewalk", "Plaza", "Parking", "Yard", "Building"];
/** Where a tree can go. */
export const PLANTABLE = [false, true, true, true, true, false];

export const idx = (x, y) => y * N + x;

/** A small seeded random generator (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── block types ─────────────────────────────────────────────────────────
// Each fills a LOT×LOT lot: `put(lx, ly, w, d, floors, roof, kind)` adds a
// building, `ground(lx, ly, w, d, type)` paves or greens a patch (the lot
// starts as yard), `tree(lx, ly)` places an existing tree.

const BLOCKS = {
  // a perimeter block: buildings around a courtyard, one passage in
  perimeter(b) {
    const h = () => b.int(4, 6);
    b.put(0, 0, 4, 1, h(), "flat", "apartments");
    b.put(4, 0, 2, 2, h(), "flat", "apartments");
    b.put(0, 1, 1, 5, h(), "flat", "apartments");
    b.put(5, 2, 1, 4, h(), "flat", "apartments");
    b.put(1, 5, 2, 1, h(), "flat", "apartments");
    b.put(4, 5, 1, 1, h(), "flat", "apartments"); // the gap at x 3 is the passage
    b.ground(1, 1, 3, 1, PLAZA);
    b.tree(2, 3);
    b.tree(3, 2);
  },
  // towers on a paved plaza
  towers(b) {
    b.ground(0, 0, LOT, LOT, PLAZA);
    const big = b.rand() < 0.5;
    if (big) b.put(0, 0, 3, 3, b.int(12, 16), "tower", "tower");
    else b.put(0, 0, 2, 3, b.int(11, 15), "tower", "tower");
    b.put(4, 3, 2, 2, b.int(7, 10), "tower", "tower");
    b.put(0, 4, 3, 2, 2, "flat", "podium");
    b.tree(4, 0);
  },
  // two rows of terraced houses with back gardens between them
  rows(b) {
    for (let i = 0; i < LOT; i++) {
      b.put(i, 0, 1, 2, b.int(2, 3), "gable", "house");
      b.put(i, 4, 1, 2, b.int(2, 3), "gable", "house");
    }
    b.tree(1, 2);
    b.tree(4, 3);
  },
  // two long slabs with parking between
  slabs(b) {
    b.put(0, 0, LOT, 2, b.int(5, 7), "flat", "apartments");
    b.put(0, 4, LOT, 2, b.int(4, 6), "flat", "apartments");
    b.ground(0, 2, LOT, 2, PARKING);
  },
  // a parking lot with a kiosk
  parking(b) {
    b.ground(0, 0, LOT, LOT, PARKING);
    b.put(0, 0, 1, 1, 1, "flat", "kiosk");
  },
  // a school: a low building, a paved schoolyard and a playing field
  school(b) {
    b.put(0, 0, 4, 3, 2, "flat", "school");
    b.ground(4, 0, 2, 3, PLAZA);
    b.ground(0, 3, LOT, 1, PLAZA);
    b.tree(5, 5);
  },
  // a warehouse with a loading yard
  warehouse(b) {
    b.put(0, 0, LOT, 4, 2, "saw", "warehouse");
    b.ground(0, 4, LOT, 2, PARKING);
  },
  // a paved square with a pavilion
  square(b) {
    b.ground(0, 0, LOT, LOT, PLAZA);
    b.put(2, 2, 2, 2, 1, "flat", "pavilion");
    b.tree(0, 0);
    b.tree(5, 5);
  },
  // detached houses in gardens
  houses(b) {
    b.put(0, 0, 2, 2, 2, "gable", "house");
    b.put(4, 0, 2, 2, b.int(1, 2), "gable", "house");
    b.put(0, 4, 2, 2, b.int(1, 2), "gable", "house");
    b.put(4, 4, 2, 2, 2, "gable", "house");
    b.tree(2, 3);
    b.tree(3, 2);
  },
};

// The middle block is a square or a school, a parking lot is always there
// (the obvious place to plant), and the rest is a varied mix.
const MIX = ["perimeter", "perimeter", "towers", "rows", "slabs", "warehouse", "houses"];

/** A district for `seed`. */
export function makeDistrict(seed) {
  const rand = rng(seed * 2654435761 + 1);
  const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  const kind = new Uint8Array(N * N).fill(ROAD);
  const bldgAt = new Int16Array(N * N).fill(-1);
  const buildings = [];
  const trees = [];

  const pool = MIX.slice();
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const types = pool.slice(0, 7);
  types.splice(int(0, 7), 0, "parking");
  types.splice(4, 0, rand() < 0.5 ? "square" : "school"); // the middle block

  for (let by = 0; by < 3; by++) {
    for (let bx = 0; bx < 3; bx++) {
      const ox = STREET + bx * (BLOCK + STREET);
      const oy = STREET + by * (BLOCK + STREET);
      for (let y = oy; y < oy + BLOCK; y++) for (let x = ox; x < ox + BLOCK; x++) kind[idx(x, y)] = WALK;
      const lx0 = ox + 1;
      const ly0 = oy + 1;
      for (let y = 0; y < LOT; y++) for (let x = 0; x < LOT; x++) kind[idx(lx0 + x, ly0 + y)] = YARD;
      // some blocks turn their lot around, so the same type varies
      const flip = rand() < 0.5;
      const mirror = rand() < 0.5;
      const at = (lx, ly, w, d) => {
        let x = lx;
        let y = ly;
        let ww = w;
        let dd = d;
        if (flip) [x, y, ww, dd] = [y, x, dd, ww];
        if (mirror) x = LOT - x - ww;
        return [lx0 + x, ly0 + y, ww, dd];
      };
      const b = {
        rand,
        int,
        put(lx, ly, w, d, floors, roof, use) {
          const [x0, y0, ww, dd] = at(lx, ly, w, d);
          const id = buildings.length;
          // a gable runs along the building's longer side
          buildings.push({ id, x0, y0, w: ww, d: dd, floors, roof, use, ridgeX: ww >= dd });
          for (let y = y0; y < y0 + dd; y++) {
            for (let x = x0; x < x0 + ww; x++) {
              kind[idx(x, y)] = BUILDING;
              bldgAt[idx(x, y)] = id;
            }
          }
        },
        ground(lx, ly, w, d, type) {
          const [x0, y0, ww, dd] = at(lx, ly, w, d);
          for (let y = y0; y < y0 + dd; y++) for (let x = x0; x < x0 + ww; x++) if (kind[idx(x, y)] !== BUILDING) kind[idx(x, y)] = type;
        },
        tree(lx, ly) {
          const [x, y] = at(lx, ly, 1, 1);
          trees.push(idx(x, y));
        },
      };
      BLOCKS[types[by * 3 + bx]](b);
    }
  }

  // street trees along one avenue's sidewalks, every other cell
  const avenue = int(0, 2);
  const ax = STREET + avenue * (BLOCK + STREET);
  for (let y = 0; y < N; y += 2) {
    [ax, ax + BLOCK - 1].forEach((x) => {
      if (kind[idx(x, y)] === WALK && (y + avenue) % 4 === 0) trees.push(idx(x, y));
    });
  }

  // elevation (m): the ground falls gently towards one corner, roads sit a
  // kerb lower than what is beside them, and a whisker of noise breaks ties
  const corner = int(0, 3);
  const elev = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = corner & 1 ? N - 1 - x : x;
      const v = corner & 2 ? N - 1 - y : y;
      const i = idx(x, y);
      elev[i] = -(u + v) * 0.04 - (kind[i] === ROAD ? 0.15 : 0) + rand() * 0.004;
    }
  }

  // residents: a cell of floor area houses about two people
  buildings.forEach((bd) => {
    bd.residents = bd.use === "kiosk" || bd.use === "pavilion" || bd.use === "warehouse" ? 0 : bd.w * bd.d * bd.floors * 2;
  });

  const unique = [...new Set(trees)].filter((i) => PLANTABLE[kind[i]]);
  return { seed, kind, bldgAt, buildings, elev, trees: unique, downhill: corner, types };
}
