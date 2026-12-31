import React, { useEffect, useRef } from "react";
import { generateCity, K } from "../lib/asciiCity";
import { hash2 } from "../pages/research/lib/utils";

// The Home background: a generated city seen from above, drawn in ASCII
// on a grid of 8px character cells (lib/asciiCity builds the plan).
// It is alive (the river ripples, traffic runs along the avenues, a train
// crosses now and then, vacant lots blink until the planner greens them)
// and it answers the pointer:
//   hover  a lens shows the plan under the characters, cross-hairs and a
//          label name what is there
//   click  a vacant lot or open ground to plant green infrastructure
//
// Two stacked canvases: the plan is drawn once and patched cell by cell;
// everything that moves is drawn on the top one, so a frame is cheap.

const CELL = 8; // CSS px per character cell
const FPS = 30;
const LENS = 7; // cells
const C = {
  ink: "#1f2018",
  tower: "#1f2018",
  mid: "#2d2e28",
  low: "#4c4d44",
  house: "#5a5c52",
  shed: "#6f7166",
  bridge: "#5a5c52",
  rail: "#6f7166",
  train: "#1f2018",
  lane: "#9a9273",
  path: "#c8c1a8",
  shade: "#c9c8bf",
  water: "#7fb0b6",
  waterDeep: "#4f8a94",
  grass: "#a9cf95",
  tree: "#4a8f3a",
  treeDeep: "#235d19",
  lot: "#9cc57f",
  lotHi: "#4a8f3a",
  gi: "#235d19",
  giHi: "#4a8f3a",
  car: "#c45a3c",
  paper: "#ffffff",
};
const BUILDING = [
  ["n", C.house],
  ["%", C.low],
  ["#", C.mid],
  ["@", C.tower],
  ["=", C.shed],
];
// the plan under the lens: one flat colour per kind of cell
const PLAN = {
  [K.LAND]: "#f4f3ec",
  [K.STREET]: "#e4dfcd",
  [K.AVENUE]: "#c8c1a8",
  [K.WATER]: "#91bfc3",
  [K.BRIDGE]: "#8c8468",
  [K.GRASS]: "#c8dda2",
  [K.TREE]: "#4a8f3a",
  [K.PATH]: "#e4dfcd",
  [K.LOT]: "#dfeccb",
  [K.GI]: "#4a8f3a",
  [K.PLAZA]: "#ece9dc",
  [K.YARD]: "#e3eed3",
  [K.RAIL]: "#6f7166",
};
const PLAN_BUILDING = ["#5a5c52", "#4c4d44", "#2d2e28", "#1f2018", "#6f7166"];
const LABEL = {
  [K.LAND]: "OPEN GROUND · CLICK TO PLANT",
  [K.STREET]: "STREET",
  [K.AVENUE]: "AVENUE",
  [K.WATER]: "RIVER",
  [K.BRIDGE]: "BRIDGE",
  [K.BUILDING]: "BUILDING",
  [K.GRASS]: "PARK · CLICK TO PLANT",
  [K.TREE]: "TREE CANOPY",
  [K.PATH]: "PARK PATH",
  [K.LOT]: "VACANT LOT · CLICK TO PLANT",
  [K.GI]: "GREEN INFRASTRUCTURE",
  [K.PLAZA]: "PLAZA · CLICK TO PLANT",
  [K.YARD]: "GARDEN · CLICK TO PLANT",
  [K.RAIL]: "RAILWAY",
};
const BUILDING_LABEL = ["HOUSE", "BUILDING", "MID-RISE", "TOWER", "WAREHOUSE"];
const PLANTABLE = new Set([K.LAND, K.GRASS, K.PLAZA, K.YARD]);

/** Glyphs drawn once per colour into a sheet; a cell is then one drawImage. */
function makeAtlas(dpr) {
  const cw = Math.round(CELL * dpr);
  const SIDE = 16;
  const sheet = document.createElement("canvas");
  sheet.width = sheet.height = cw * SIDE;
  const g = sheet.getContext("2d");
  g.font = `${cw}px "PixelMono8", monospace`;
  g.textBaseline = "alphabetic";
  const slots = new Map();
  return {
    cw,
    draw(ctx, ch, color, col, row) {
      const key = ch + color;
      let s = slots.get(key);
      if (s === undefined) {
        s = slots.size % (SIDE * SIDE);
        g.clearRect((s % SIDE) * cw, Math.floor(s / SIDE) * cw, cw, cw);
        g.fillStyle = color;
        g.fillText(ch, (s % SIDE) * cw, Math.floor(s / SIDE) * cw + Math.round(cw * 0.875));
        slots.set(key, s);
      }
      ctx.drawImage(sheet, (s % SIDE) * cw, Math.floor(s / SIDE) * cw, cw, cw, col * cw, row * cw, cw, cw);
    },
  };
}

export function AsciiCity() {
  const wrap = useRef(null);
  const baseRef = useRef(null);
  const topRef = useRef(null);

  useEffect(() => {
    const el = wrap.current;
    const base = baseRef.current;
    const top = topRef.current;
    if (!el || !base || !top) return undefined;
    const bctx = base.getContext("2d");
    const tctx = top.getContext("2d");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let city = null;
    let atlas = null;
    let cols = 0;
    let rows = 0;
    let cw = CELL;
    let dpr = 1;
    let water = [];
    let lots = [];
    let cars = [];
    let ripples = [];
    let wave = 0;
    let tick = 0;
    let nextPlan = FPS * 4;
    let train = -1; // index of the engine along the rail, or -1 while none runs
    let nextTrain = FPS * 3;
    const mouse = { x: -1, y: -1, on: false };

    // what a cell shows: [glyph, colour], or nothing
    const look = (i, x, y) => {
      const k = city.kind[i];
      const t = city.tone[i];
      const h = hash2(x, y, 41);
      switch (k) {
        case K.BUILDING:
          return BUILDING[t];
        case K.WATER: {
          const s = Math.sin(wave + x * 0.55 + y * 0.35);
          return s > 0.3 ? ["~", C.waterDeep] : s > -0.45 ? ["~", C.water] : ["-", C.water];
        }
        case K.BRIDGE:
          return [t === 1 ? "=" : t === 2 ? "H" : "#", t === 3 ? C.rail : C.bridge];
        case K.RAIL:
          return [t === 1 ? "|" : x % 2 === 0 ? "+" : "-", C.rail];
        case K.GRASS:
          return [h < 0.5 ? "," : ".", C.grass];
        case K.TREE:
          return h < 0.5 ? ["*", C.tree] : ["&", C.treeDeep];
        case K.PATH:
          return [":", C.path];
        case K.LOT:
          return [":", C.lot];
        case K.GI:
          return h < 0.6 ? ["*", C.gi] : ['"', C.giHi];
        case K.AVENUE:
          if (t === 1 && x % 2 === 0) return ["-", C.lane];
          if (t === 2 && y % 2 === 0) return ["|", C.lane];
          break;
        case K.PLAZA:
          if ((x + y) % 2 === 0) return [".", C.lane];
          break;
        case K.YARD:
          if (h < 0.12) return [".", C.grass];
          break;
        default:
          break;
      }
      return city.shade[i] ? [":", C.shade] : null;
    };

    const paintCell = (i) => {
      const x = i % cols;
      const y = (i / cols) | 0;
      bctx.clearRect(x * cw, y * cw, cw, cw);
      const g = look(i, x, y);
      if (g) atlas.draw(bctx, g[0], g[1], x, y);
    };

    const build = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      cols = Math.ceil(el.clientWidth / CELL);
      rows = Math.ceil(el.clientHeight / CELL);
      if (cols < 4 || rows < 4) return;
      atlas = makeAtlas(dpr);
      cw = atlas.cw;
      [base, top].forEach((cv) => {
        cv.width = cols * cw;
        cv.height = rows * cw;
        cv.style.width = `${cols * CELL}px`;
        cv.style.height = `${rows * CELL}px`;
      });
      city = generateCity(cols, rows);
      water = [];
      lots = [];
      for (let i = 0; i < cols * rows; i++) {
        if (city.kind[i] === K.WATER) water.push(i);
        if (city.kind[i] === K.LOT) lots.push(i);
        paintCell(i);
      }
      // traffic: a car every so often along each avenue
      cars = [];
      city.lanes.forEach((lane, li) => {
        const len = lane.horizontal ? cols : rows;
        for (let k = Math.floor(hash2(li, 1, 43) * 30); k < len; k += 26 + Math.floor(hash2(li, k, 45) * 30)) {
          cars.push({ lane, at: k, dir: hash2(li, k, 47) < 0.5 ? 1 : -1, every: 3 + Math.floor(hash2(li, k, 49) * 3) });
        }
      });
      ripples = [];
    };

    // ── planting ────────────────────────────────────────────────────────
    const inside = (x, y) => x >= 0 && y >= 0 && x < cols && y < rows;
    const greenLot = (start) => {
      const stack = [start];
      const done = new Set([start]);
      while (stack.length && done.size < 400) {
        const i = stack.pop();
        city.kind[i] = K.GI;
        paintCell(i);
        const x = i % cols;
        const y = (i / cols) | 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (!inside(x + dx, y + dy)) continue;
          const j = (y + dy) * cols + x + dx;
          if (city.kind[j] === K.LOT && !done.has(j)) {
            done.add(j);
            stack.push(j);
          }
        }
      }
      lots = lots.filter((i) => city.kind[i] === K.LOT);
      ripples.push({ x: start % cols, y: (start / cols) | 0, r: 1, life: 1 });
    };
    const plantAt = (x, y) => {
      if (!inside(x, y)) return;
      const i = y * cols + x;
      const k = city.kind[i];
      if (k === K.LOT) return greenLot(i);
      if (!PLANTABLE.has(k)) return;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (!inside(x + dx, y + dy) || Math.abs(dx) + Math.abs(dy) > 2) continue;
          const j = (y + dy) * cols + x + dx;
          if (PLANTABLE.has(city.kind[j])) {
            city.kind[j] = K.GI;
            paintCell(j);
          }
        }
      }
      ripples.push({ x, y, r: 1, life: 1 });
    };

    // ── a frame of the moving layer ─────────────────────────────────────
    const drawTop = () => {
      tctx.clearRect(0, 0, top.width, top.height);

      if (!still) {
        // the river: repaint its cells a few times a second
        if (tick % 6 === 0) {
          wave += 0.45;
          for (const i of water) paintCell(i);
        }
        // vacant lots blink
        const on = Math.sin(tick * 0.12) > 0.2;
        if (on) for (const i of lots) atlas.draw(tctx, ":", C.lotHi, i % cols, (i / cols) | 0);
        // the planner greens a vacant lot now and then
        if (--nextPlan <= 0) {
          if (lots.length) greenLot(lots[Math.floor(Math.random() * lots.length)]);
          nextPlan = FPS * (4 + Math.random() * 5);
        }
        // traffic
        for (const car of cars) {
          const len = car.lane.horizontal ? cols : rows;
          if (tick % car.every === 0) car.at = (car.at + car.dir + len) % len;
          const x = car.lane.horizontal ? car.at : car.lane.pos;
          const y = car.lane.horizontal ? car.lane.pos : car.at;
          const k = city.kind[y * cols + x];
          if (k !== K.AVENUE && k !== K.BRIDGE) continue; // an avenue broken by the river
          tctx.clearRect(x * cw, y * cw, cw, cw);
          tctx.fillStyle = C.paper;
          tctx.fillRect(x * cw, y * cw, cw, cw);
          atlas.draw(tctx, "o", C.car, x, y);
        }
        // a train: eight cars along the railway
        if (train < 0 && --nextTrain <= 0 && city.rail.length) train = 0;
        if (train >= 0) {
          if (tick % 2 === 0) train += 1;
          for (let c = 0; c < 8; c++) {
            const i = city.rail[train - c];
            if (i === undefined) continue;
            const x = i % cols;
            const y = (i / cols) | 0;
            tctx.fillStyle = C.paper;
            tctx.fillRect(x * cw, y * cw, cw, cw);
            atlas.draw(tctx, c === 0 ? "@" : "#", C.train, x, y);
          }
          if (train - 8 > city.rail.length) {
            train = -1;
            nextTrain = FPS * (8 + Math.random() * 8);
          }
        }
      }

      // ripples: a ring of glyphs that widens and thins out
      for (let r = ripples.length - 1; r >= 0; r--) {
        const rp = ripples[r];
        rp.r += 0.45;
        rp.life -= 0.035;
        if (rp.life <= 0) {
          ripples.splice(r, 1);
          continue;
        }
        const glyph = rp.life > 0.66 ? "#" : rp.life > 0.33 ? "+" : ".";
        const steps = Math.max(8, Math.round(rp.r * 6));
        let last = -1;
        for (let s = 0; s < steps; s++) {
          const a = (s / steps) * Math.PI * 2;
          const x = Math.round(rp.x + Math.cos(a) * rp.r);
          const y = Math.round(rp.y + Math.sin(a) * rp.r);
          if (!inside(x, y) || y * cols + x === last) continue;
          last = y * cols + x;
          atlas.draw(tctx, glyph, C.gi, x, y);
        }
      }

      if (!mouse.on) return;
      const gx = Math.floor(mouse.x / CELL);
      const gy = Math.floor(mouse.y / CELL);
      if (!inside(gx, gy)) return;

      // cross-hairs, in characters
      tctx.globalAlpha = 0.5;
      for (let x = gx % 2; x < cols; x += 2) if (Math.abs(x - gx) > LENS) atlas.draw(tctx, "-", C.tree, x, gy);
      for (let y = gy % 2; y < rows; y += 2) if (Math.abs(y - gy) > LENS) atlas.draw(tctx, "|", C.tree, gx, y);
      tctx.globalAlpha = 1;

      // the lens: the plan itself, as flat pixels, with a stepped rim
      const inLens = (x, y) => (x - gx) ** 2 + (y - gy) ** 2 <= LENS * LENS;
      const rim = Math.max(1, Math.round(dpr * 2));
      for (let y = gy - LENS; y <= gy + LENS; y++) {
        for (let x = gx - LENS; x <= gx + LENS; x++) {
          if (!inside(x, y) || !inLens(x, y)) continue;
          const i = y * cols + x;
          const k = city.kind[i];
          tctx.fillStyle = k === K.BUILDING ? PLAN_BUILDING[city.tone[i]] : PLAN[k];
          tctx.fillRect(x * cw, y * cw, cw, cw);
          tctx.fillStyle = C.ink;
          if (!inLens(x - 1, y)) tctx.fillRect(x * cw, y * cw, rim, cw);
          if (!inLens(x + 1, y)) tctx.fillRect((x + 1) * cw - rim, y * cw, rim, cw);
          if (!inLens(x, y - 1)) tctx.fillRect(x * cw, y * cw, cw, rim);
          if (!inLens(x, y + 1)) tctx.fillRect(x * cw, (y + 1) * cw - rim, cw, rim);
        }
      }
      // the cell under the pointer
      tctx.fillStyle = C.car;
      tctx.fillRect(gx * cw, gy * cw, cw, rim);
      tctx.fillRect(gx * cw, (gy + 1) * cw - rim, cw, rim);
      tctx.fillRect(gx * cw, gy * cw, rim, cw);
      tctx.fillRect((gx + 1) * cw - rim, gy * cw, rim, cw);

      // label
      const i = gy * cols + gx;
      const k = city.kind[i];
      const t = city.tone[i];
      const text = k === K.BUILDING ? BUILDING_LABEL[t] : k === K.WATER && t === 1 ? "POND" : k === K.BRIDGE && t === 3 ? "RAILWAY BRIDGE" : LABEL[k];
      const px = (v) => Math.round(v * dpr);
      tctx.font = `${px(16)}px "PixelNormal", monospace`;
      tctx.textBaseline = "alphabetic";
      const tw = Math.ceil(tctx.measureText(text).width / dpr);
      const bw = tw + 20;
      const bh = 28;
      let bx = mouse.x + (LENS + 2) * CELL;
      let by = mouse.y - bh / 2;
      if (bx + bw + 4 > cols * CELL) bx = mouse.x - (LENS + 2) * CELL - bw;
      by = Math.max(4, Math.min(rows * CELL - bh - 6, by));
      tctx.fillStyle = C.ink;
      tctx.fillRect(px(bx + 4), px(by + 4), px(bw), px(bh));
      tctx.fillRect(px(bx), px(by), px(bw), px(bh));
      tctx.fillStyle = C.paper;
      tctx.fillRect(px(bx + 2), px(by + 2), px(bw - 4), px(bh - 4));
      tctx.fillStyle = C.ink;
      tctx.fillText(text, px(bx + 10), px(by + 19));
    };

    // ── loop ────────────────────────────────────────────────────────────
    let raf = 0;
    let prev = 0;
    let ready = false;
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      if (!ready || now - prev < 1000 / FPS - 2) return;
      prev = now;
      tick += 1;
      drawTop();
    };

    const onMove = (e) => {
      const r = top.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
      mouse.on = e.pointerType !== "touch" && mouse.x >= 0 && mouse.y >= 0 && mouse.x < r.width && mouse.y < r.height;
    };
    const onLeave = (e) => {
      if (!e.relatedTarget) mouse.on = false;
    };
    const onClick = (e) => {
      if (!city) return;
      const r = top.getBoundingClientRect();
      plantAt(Math.floor((e.clientX - r.left) / CELL), Math.floor((e.clientY - r.top) / CELL));
    };

    let resizeTimer = 0;
    const ro = new ResizeObserver(() => {
      if (!ready) return;
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(build, 150);
    });
    ro.observe(el);

    let alive = true;
    const start = () => {
      if (!alive) return;
      build();
      ready = true;
      drawTop();
      raf = requestAnimationFrame(loop);
    };
    const fonts = document.fonts && document.fonts.load ? Promise.all([document.fonts.load('8px "PixelMono8"'), document.fonts.load('16px "PixelNormal"')]) : Promise.resolve();
    fonts.then(start, start);

    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onLeave);
    top.addEventListener("click", onClick);

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.clearTimeout(resizeTimer);
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onLeave);
      top.removeEventListener("click", onClick);
    };
  }, []);

  return (
    <div className="ascii-city" ref={wrap} aria-hidden="true">
      <canvas ref={baseRef} />
      <canvas ref={topRef} />
    </div>
  );
}
