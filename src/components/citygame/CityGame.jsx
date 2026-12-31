import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Stage } from "../../pages/research/components/Stage";
import { FX_LAYER, isRealClick } from "../../pages/research/lib/pixel";
import { clamp, damp, useCoarsePointer, useReducedMotion } from "../../pages/research/lib/utils";
import { PxIcon } from "../PxIcon";
import { BUILDING, CELL_M, KIND_NAMES, N, PARKING, PLANTABLE, STREETS, STREET_W, WALK, idx, makeDistrict } from "./district";
import { prepare, sample, simulate } from "./sim";
import { GOALS, makePlanner } from "./plan";

// The tree game: a small city district in which visitors plant (and
// remove) trees, then switch on the heat, water and access layers to see
// what one decision does beyond its own cell. One component serves both
// pages: dark on Research, light on About.

const TREE_COST = 20;
const BUDGET = 200;
const GROW_MS = 7000; // a sapling's growth to a full tree
const SAPLING = 0.15; // maturity when planted
const FLOOR = 0.42; // world units per storey (a cell is one unit)
const RAIN_MM = 25;

const THEMES = {
  dark: {
    bg: "#07100a",
    ground: ["#272c29", "#555c57", "#646b66", "#3a403c", "#4b5249", "#555c57"],
    marks: "#8f9792",
    wall: "#8a928c",
    roof: "#aab1ab",
    win: "#3f4742",
    trees: ["#56d65c", "#6ae36c", "#82ef7e"], // planted in the game: bright
    own: ["#0d2614", "#102c18", "#13331c"], // the district's own: near-black green
    sapling: "#7dff9a",
    trunk: "#5b4632",
    hover: "#7dff9a",
    deny: "#ff5f57",
    water: "#e9f7ff",
    air: "#e3efe7",
    airCool: "#7dffd9",
  },
  light: {
    bg: "#ffffff",
    ground: ["#8f8f8a", "#d2d2cc", "#e2e2dc", "#b6b6af", "#c9c9bf", "#d2d2cc"],
    marks: "#f6f6f2",
    wall: "#f1f1ed",
    roof: "#dcdcd5",
    win: "#a9a9a2",
    trees: ["#5fc63a", "#74d44c", "#8ce062"],
    own: ["#0f2a0b", "#12310e", "#163911"],
    sapling: "#a8d68e",
    trunk: "#6b5440",
    hover: "#235d19",
    deny: "#c0392b",
    water: "#0b4fa8",
    air: "#7d8a84",
    airCool: "#139e86",
  },
};

// map colours for the layers (low -> high)
const RAMPS = {
  heat: ["#2f9e6f", "#9fd8a0", "#f2efe4", "#f5a25d", "#e6553d"],
  water: ["#c9d3dc", "#9cc7ef", "#5aa2ea", "#2c6fd1", "#173f8f"],
  access: ["#d9d4e3", "#c4a8ea", "#a070e0", "#7e3fd0", "#5a1fa3"],
};
const LAYERS = [
  { id: "heat", icon: "temp", label: "Heat", name: "STREET HEAT", lo: "28°C", hi: "40°C" },
  { id: "water", icon: "drop", label: "Water", name: "STORM RUNOFF", lo: "DRY", hi: "FLOODED" },
  { id: "access", icon: "walk", label: "Access", name: "WALK TO TREES", lo: "FAR", hi: "CLOSE" },
];

const hexRgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255);
function ramp(stops, t) {
  const v = clamp(t, 0, 1) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(v));
  const a = hexRgb(stops[i]);
  const b = hexRgb(stops[i + 1]);
  const f = v - i;
  return [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * f);
}
const easeOut = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

// ── the model ───────────────────────────────────────────────────────────

const levelOf = (m) => Math.round(m * 8) / 8; // the models see growth in eighths

const grownAll = (cells) => new Map([...cells].map((c) => [c, 1]));

function useCity(reduced) {
  // a new district every visit
  const [seed, setSeed] = useState(() => 1 + Math.floor(Math.random() * 999999));
  const [wind, setWind] = useState(30);
  const [rain, setRain] = useState(RAIN_MM);
  const district = useMemo(() => makeDistrict(seed), [seed]);
  const prep = useMemo(() => prepare(district, wind), [district, wind]);
  const [trees, setTrees] = useState(() => new Map());
  const [budget, setBudget] = useState(BUDGET);
  const [tick, setTick] = useState(0);
  // the auto plan: { goal, state: "thinking" | "auto" | "mine", progress, mine, mineResult, cells, autoResult }
  const [plan, setPlan] = useState(null);
  const job = useRef(null);
  const stopJob = () => {
    const j = job.current;
    if (!j) return;
    window.cancelAnimationFrame(j.raf);
    j.timers.forEach((t) => window.clearTimeout(t));
    if (j.worker) j.worker.terminate();
    job.current = null;
  };
  const endPlan = () => {
    stopJob();
    setPlan(null);
  };
  useEffect(() => stopJob, []);

  // a new district starts with its own trees, grown
  useEffect(() => {
    const now = performance.now();
    setTrees(new Map(district.trees.map((c) => [c, { planted: false, born: now - GROW_MS }])));
    setBudget(BUDGET);
  }, [district]);
  // a plan is only good for the wind and storm it was made for
  useEffect(endPlan, [district, prep, rain]); // eslint-disable-line react-hooks/exhaustive-deps

  const maturity = (t, now) => (t.planted && !reduced ? SAPLING + (1 - SAPLING) * easeOut((now - t.born) / GROW_MS) : 1);

  // while saplings grow, the models are rerun as they pass each eighth
  const growing = useMemo(() => [...trees.values()].some((t) => t.planted && performance.now() - t.born < GROW_MS), [trees, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!growing) return undefined;
    const id = window.setInterval(() => setTick((k) => k + 1), 300);
    return () => window.clearInterval(id);
  }, [growing]);

  const levels = useMemo(() => {
    const now = performance.now();
    const m = new Map();
    trees.forEach((t, c) => m.set(c, levelOf(maturity(t, now))));
    return m;
  }, [trees, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const levelKey = useMemo(() => [...levels.entries()].map(([c, m]) => `${c}:${m}`).join(","), [levels]);

  const result = useMemo(() => simulate(district, prep, levels, { rain }), [district, prep, levelKey, rain]); // eslint-disable-line react-hooks/exhaustive-deps
  // the yardstick: the district as it was, with its own trees
  const base = useMemo(() => simulate(district, prep, new Map(district.trees.map((c) => [c, 1])), { rain }), [district, prep, rain]);

  const plant = (c) => {
    if (!PLANTABLE[district.kind[c]] || trees.has(c) || budget < TREE_COST) return false;
    endPlan();
    const next = new Map(trees);
    next.set(c, { planted: true, born: performance.now() });
    setTrees(next);
    setBudget((b) => b - TREE_COST);
    return true;
  };
  const remove = (c) => {
    const t = trees.get(c);
    if (!t) return false;
    endPlan();
    const next = new Map(trees);
    next.delete(c);
    setTrees(next);
    if (t.planted) setBudget((b) => b + TREE_COST); // your own tree: the money comes back
    return true;
  };
  const reset = () => {
    endPlan();
    const now = performance.now();
    setTrees(new Map(district.trees.map((c) => [c, { planted: false, born: now - GROW_MS }])));
    setBudget(BUDGET);
  };

  // swap the trees for a plan's: the district's own come back, the visitor's
  // go unless the plan has a tree there too, and the plan's arrive one by one
  const show = (p, j) => {
    job.current = j;
    const now = performance.now();
    const kept = p.cells.filter((c) => trees.has(c) && trees.get(c).planted);
    const next = new Map();
    district.trees.forEach((c) => next.set(c, trees.has(c) && !trees.get(c).planted ? trees.get(c) : { planted: false, born: now - GROW_MS }));
    kept.forEach((c) => next.set(c, trees.get(c)));
    setTrees(next);
    setBudget(BUDGET - kept.length * TREE_COST);
    setPlan({ ...p, state: "auto" });
    p.cells
      .filter((c) => !kept.includes(c))
      .forEach((c, k) => {
        const add = () => {
          setTrees((prev) => new Map(prev).set(c, { planted: true, born: performance.now() }));
          setBudget((b) => b - TREE_COST);
        };
        j.timers.push(window.setTimeout(add, reduced ? 0 : 240 + k * 200));
      });
  };

  /**
   * Plan the budget for one goal, then show it. The planning runs in a
   * worker; where one cannot start, in slices between frames here.
   */
  const runPlan = (goal) => {
    if (plan && plan.state === "mine" && plan.goal === goal) {
      stopJob();
      show(plan, { raf: 0, timers: [] }); // the same plan as before
      return;
    }
    stopJob();
    const mine = new Map(trees);
    const mineResult = simulate(district, prep, grownAll(trees.keys()), { rain });
    const yours = [...trees.entries()].filter(([, t]) => t.planted).map(([c]) => c);
    const count = BUDGET / TREE_COST;
    const j = { raf: 0, timers: [], worker: null };
    job.current = j;
    setPlan({ goal, state: "thinking", progress: 0, mine, mineResult });
    const progress = (v) => setPlan((p) => (p && p.state === "thinking" ? { ...p, progress: v } : p));
    const done = (cells) => {
      if (job.current !== j) return;
      if (j.worker) j.worker.terminate();
      j.worker = null;
      const autoResult = simulate(district, prep, grownAll([...district.trees, ...cells]), { rain });
      show({ goal, mine, mineResult, cells, autoResult }, j);
    };
    const here = () => {
      const planner = makePlanner(district, prep, { rain }, goal, count, yours);
      let told = 0;
      const slice = () => {
        if (job.current !== j) return;
        const t0 = performance.now();
        while (!planner.done && performance.now() - t0 < 10) planner.step();
        if (planner.done) return done(planner.cells);
        if (t0 - told > 120) {
          told = t0;
          progress(planner.progress);
        }
        j.raf = window.requestAnimationFrame(slice);
        return undefined;
      };
      j.raf = window.requestAnimationFrame(slice);
    };
    try {
      j.worker = new Worker(/* webpackChunkName: "city-plan" */ new URL("./plan.worker.js", import.meta.url));
    } catch (e) {
      j.worker = null;
    }
    if (!j.worker) return here();
    j.worker.onmessage = ({ data }) => {
      if (job.current !== j) return;
      if (data.cells) done(data.cells);
      else progress(data.progress);
    };
    j.worker.onerror = (e) => {
      if (e.preventDefault) e.preventDefault();
      if (j.worker) j.worker.terminate();
      j.worker = null;
      if (job.current === j) here();
    };
    j.worker.postMessage({ seed, wind, rain, goal, count, mine: yours });
    return undefined;
  };

  /** Back from the plan to the visitor's own trees, grown. */
  const backToMine = () => {
    if (!plan || !plan.mine) return;
    stopJob();
    const now = performance.now();
    const next = new Map();
    plan.mine.forEach((t, c) => next.set(c, { planted: t.planted, born: now - GROW_MS }));
    setTrees(next);
    setBudget(BUDGET - [...next.values()].filter((t) => t.planted).length * TREE_COST);
    setPlan({ ...plan, state: "mine" });
  };

  return { seed, setSeed, wind, setWind, rain, setRain, district, prep, trees, budget, result, base, maturity, plant, remove, reset, plan, runPlan, backToMine, endPlan };
}

// ── materials and shapes ────────────────────────────────────────────────

/** Lambert material that paints rows of windows on vertical faces, by world position. */
function windowMaterial(winColor) {
  const m = new THREE.MeshLambertMaterial({ color: "#ffffff" });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.cgWin = { value: new THREE.Color(winColor) };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCgWorld;\nvarying vec3 vCgNormal;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 cgW = vec4(transformed, 1.0);
        vec3 cgN = objectNormal;
        #ifdef USE_INSTANCING
          cgW = instanceMatrix * cgW;
          cgN = mat3(instanceMatrix) * cgN;
        #endif
        vCgWorld = (modelMatrix * cgW).xyz;
        vCgNormal = normalize(mat3(modelMatrix) * cgN);`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 cgWin;\nvarying vec3 vCgWorld;\nvarying vec3 vCgNormal;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        if (abs(vCgNormal.y) < 0.5) {
          float along = abs(vCgNormal.x) > 0.5 ? vCgWorld.z : vCgWorld.x;
          float fy = fract(vCgWorld.y / ${FLOOR.toFixed(3)});
          float fx = fract(along * 2.0);
          if (vCgWorld.y > 0.3 && fy > 0.32 && fy < 0.78 && fx > 0.22 && fx < 0.72) diffuseColor.rgb = cgWin;
        }`
      );
  };
  return m;
}

/** A unit gable (triangular prism): base 1×1 at y 0, ridge along z at y 1. */
function prismGeometry() {
  const g = new THREE.BufferGeometry();
  const v = [
    // two gable ends
    -0.5, 0, 0.5, 0.5, 0, 0.5, 0, 1, 0.5,
    0.5, 0, -0.5, -0.5, 0, -0.5, 0, 1, -0.5,
    // two slopes
    -0.5, 0, -0.5, -0.5, 0, 0.5, 0, 1, 0.5,
    -0.5, 0, -0.5, 0, 1, 0.5, 0, 1, -0.5,
    0.5, 0, 0.5, 0.5, 0, -0.5, 0, 1, -0.5,
    0.5, 0, 0.5, 0, 1, -0.5, 0, 1, 0.5,
  ];
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}

// ── scene parts ─────────────────────────────────────────────────────────

const cellXY = (c) => [c % N, Math.floor(c / N)];
// world position of a cell's centre: the district is centred on the origin
const wx = (x) => x + 0.5 - N / 2;
const GROUND_H = [0.1, 0.16, 0.16, 0.16, 0.16, 0.16];

function setInstance(mesh, i, x, y, z, sx, sy, sz, ry = 0) {
  const o = setInstance.o || (setInstance.o = new THREE.Object3D());
  o.position.set(x, y, z);
  o.rotation.set(0, ry, 0);
  o.scale.set(sx, sy, sz);
  o.updateMatrix();
  mesh.setMatrixAt(i, o.matrix);
}

function finish(mesh, count) {
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
}

/** The ground: one block per cell, kerbs a little higher than the road. */
function Ground({ district, palette, layer, result, onCell }) {
  const ref = useRef();
  const now = useRef(new Float32Array(N * N * 3)).current;
  const goal = useRef(new Float32Array(N * N * 3)).current;
  const first = useRef(true);
  const dirty = useRef(true);

  useEffect(() => {
    const mesh = ref.current;
    district.kind.forEach((k, c) => {
      const [x, y] = cellXY(c);
      const h = GROUND_H[k];
      setInstance(mesh, c, wx(x), h / 2, wx(y), 1, h, 1);
    });
    finish(mesh, N * N);
    first.current = true;
  }, [district]);

  // the colours each cell is heading for; they ease there frame by frame
  useEffect(() => {
    const base = palette.ground.map(hexRgb);
    district.kind.forEach((k, c) => {
      let rgb = base[k];
      if (layer && k !== BUILDING) {
        if (layer === "heat") rgb = ramp(RAMPS.heat, (result.temp[c] - 28) / 12);
        else if (layer === "water") {
          // only where water really runs does the ground turn blue
          const t = Math.log1p(result.flow[c] * 2) / Math.log1p(60);
          const w = clamp((t - 0.18) / 0.3, 0, 1);
          const blue = ramp(RAMPS.water, t);
          rgb = rgb.map((v, k) => v + (blue[k] - v) * w);
        }
        else rgb = ramp(RAMPS.access, result.access[c]);
      }
      goal.set(rgb, c * 3);
    });
    if (first.current) {
      now.set(goal);
      first.current = false;
    }
    dirty.current = true;
  }, [district, palette, layer, result, goal, now]);

  const color = useMemo(() => new THREE.Color(), []);
  useFrame((_, dt) => {
    const mesh = ref.current;
    if (!mesh || !dirty.current) return;
    let moved = false;
    const f = 1 - Math.exp(-10 * dt);
    for (let i = 0; i < now.length; i++) {
      const d = goal[i] - now[i];
      if (Math.abs(d) > 0.002) {
        now[i] += d * f;
        moved = true;
      } else now[i] = goal[i];
    }
    for (let c = 0; c < N * N; c++) {
      color.setRGB(now[c * 3], now[c * 3 + 1], now[c * 3 + 2], THREE.SRGBColorSpace);
      mesh.setColorAt(c, color);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (!moved) dirty.current = false;
  });

  return (
    <instancedMesh ref={ref} args={[null, null, N * N]} frustumCulled={false} {...onCell((e) => e.instanceId)}>
      <boxGeometry args={[1, 1, 1]} />
      <meshLambertMaterial color="#ffffff" />
    </instancedMesh>
  );
}

/** Lane dashes, zebra crossings and parking bays, drawn flat on the ground. */
function Markings({ district, palette }) {
  const ref = useRef();
  const marks = useMemo(() => {
    const list = [];
    const { kind } = district;
    const crossing = (v) => STREETS.some((s) => v >= s - 1 && v <= s + STREET_W);
    STREETS.forEach((s) => {
      const seam = wx(s) + 0.5; // the line between a street's two lanes
      for (let v = 0; v < N; v++) {
        if (crossing(v) || v % 2) continue;
        // lane dashes on every other cell, along both directions
        list.push([wx(v), seam, 0.5, 0.1]);
        list.push([seam, wx(v), 0.1, 0.5]);
      }
    });
    // parking bays: a painted line at the edge of each parking cell
    for (let c = 0; c < N * N; c++) {
      if (kind[c] !== PARKING) continue;
      const [x, y] = cellXY(c);
      list.push([wx(x) - 0.47, wx(y), 0.05, 0.72]);
    }
    return list;
  }, [district]);

  useEffect(() => {
    const mesh = ref.current;
    marks.forEach(([x, z, sx, sz], i) => setInstance(mesh, i, x, GROUND_H[0] + 0.005, z, sx, 0.01, sz));
    finish(mesh, marks.length);
  }, [marks]);

  return (
    <instancedMesh ref={ref} args={[null, null, 1200]} frustumCulled={false} layers={FX_LAYER} raycast={() => null}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color={palette.marks} toneMapped={false} />
    </instancedMesh>
  );
}

/** Buildings: walls with windows, roofs, parapets, rooftop units, gables. */
function Buildings({ district, palette, layer, result, onCell }) {
  const walls = useRef();
  const plain = useRef();
  const gables = useRef();
  const wallMat = useMemo(() => windowMaterial(palette.win), [palette.win]);
  const prism = useMemo(prismGeometry, []);
  useEffect(() => () => {
    wallMat.dispose();
    prism.dispose();
  }, [wallMat, prism]);

  // which building each wall instance is, for hovering and tinting
  const parts = useMemo(() => {
    const wallList = [];
    const plainList = [];
    const gableList = [];
    district.buildings.forEach((b) => {
      const cx = wx(b.x0) + (b.w - 1) / 2;
      const cz = wx(b.y0) + (b.d - 1) / 2;
      const w = b.w - 0.12;
      const d = b.d - 0.12;
      const h = b.floors * FLOOR;
      const base = GROUND_H[WALK];
      if (b.roof === "tower" && b.floors >= 8) {
        // a setback crown: the top three floors step in
        const low = (b.floors - 3) * FLOOR;
        wallList.push({ b, x: cx, y: base + low / 2, z: cz, sx: w, sy: low, sz: d });
        wallList.push({ b, x: cx, y: base + low + (3 * FLOOR) / 2, z: cz, sx: w - 0.3, sy: 3 * FLOOR, sz: d - 0.3 });
        plainList.push({ b, x: cx + 0.15, y: base + h + 0.12, z: cz - 0.1, sx: 0.5, sy: 0.24, sz: 0.4, roof: true });
      } else {
        wallList.push({ b, x: cx, y: base + h / 2, z: cz, sx: w, sy: h, sz: d });
      }
      if (b.roof === "gable") {
        const ry = b.ridgeX ? Math.PI / 2 : 0;
        gableList.push({ b, x: cx, y: base + h, z: cz, sx: b.ridgeX ? d : w, sy: 0.55, sz: b.ridgeX ? w : d, ry });
      } else if (b.roof === "saw") {
        const teeth = Math.max(2, b.d);
        for (let k = 0; k < teeth; k++) {
          const z = wx(b.y0) - 0.5 + (k + 0.5) * (b.d / teeth);
          gableList.push({ b, x: cx, y: base + h, z, sx: b.d / teeth - 0.02, sy: 0.35, sz: w, ry: Math.PI / 2 });
        }
      } else if (b.roof === "flat" || b.roof === "tower") {
        // a parapet ring reads as a thin lighter cap
        plainList.push({ b, x: cx, y: base + h + 0.04, z: cz, sx: w - (b.roof === "tower" && b.floors >= 8 ? 0.3 : 0), sy: 0.08, sz: d - (b.roof === "tower" && b.floors >= 8 ? 0.3 : 0), roof: true });
        if (b.w * b.d >= 4 && b.use !== "podium") plainList.push({ b, x: cx - 0.2, y: base + h + 0.18, z: cz + 0.15, sx: 0.45, sy: 0.22, sz: 0.35, roof: true });
      }
    });
    return { wallList, plainList, gableList };
  }, [district]);

  useEffect(() => {
    const c = new THREE.Color();
    const tint = (b, roof) => {
      if (layer === "access" && b.residents > 0) {
        const rgb = ramp(RAMPS.access, result.buildingAccess[b.id]);
        return c.setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
      }
      return c.set(roof ? palette.roof : palette.wall);
    };
    [
      [walls.current, parts.wallList, false],
      [plain.current, parts.plainList, true],
      [gables.current, parts.gableList, true],
    ].forEach(([mesh, list, roof]) => {
      list.forEach((p, i) => {
        setInstance(mesh, i, p.x, p.y, p.z, p.sx, p.sy, p.sz, p.ry || 0);
        mesh.setColorAt(i, tint(p.b, roof || p.roof));
      });
      finish(mesh, list.length);
    });
  }, [parts, palette, layer, result]);

  const hit = (list) => onCell((e) => {
    const p = list[e.instanceId];
    return p ? idx(p.b.x0, p.b.y0) : null;
  });

  return (
    <>
      <instancedMesh ref={walls} args={[null, null, 128]} material={wallMat} frustumCulled={false} {...hit(parts.wallList)}>
        <boxGeometry args={[1, 1, 1]} />
      </instancedMesh>
      <instancedMesh ref={plain} args={[null, null, 128]} frustumCulled={false} {...hit(parts.plainList)}>
        <boxGeometry args={[1, 1, 1]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
      <instancedMesh ref={gables} args={[null, null, 128]} geometry={prism} frustumCulled={false} {...hit(parts.gableList)}>
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
    </>
  );
}

/**
 * Trees: a trunk and two stacked crowns, grown by maturity; new ones pop
 * up, removed ones shrink away. They take no clicks: a crown overlaps the
 * cell behind it on screen, and a click meant for that cell would remove
 * the tree. The pointer works on the ground, where the outline shows.
 */
function Trees({ trees, maturity, palette, layer, reduced }) {
  const trunk = useRef();
  const low = useRef();
  const top = useRef();
  const shown = useRef(new Map()).current; // cell -> { scale, tree, gone }
  const greens = useMemo(() => palette.trees.map((h) => new THREE.Color(h)), [palette]);
  const owns = useMemo(() => palette.own.map((h) => new THREE.Color(h)), [palette]);
  const sapling = useMemo(() => new THREE.Color(palette.sapling), [palette]);
  const color = useMemo(() => new THREE.Color(), []);
  const grey = useMemo(() => new THREE.Color(0.55, 0.62, 0.57), []);

  // a tree that is no longer there stays a moment, shrinking
  useEffect(() => {
    trees.forEach((t, c) => {
      const s = shown.get(c);
      if (s) Object.assign(s, { tree: t, gone: false });
      else shown.set(c, { scale: reduced || !t.planted ? 1 : 0, tree: t, gone: false });
    });
    shown.forEach((s, c) => {
      if (!trees.has(c)) s.gone = true;
    });
  }, [trees, reduced, shown]);

  useFrame((_, dt) => {
    if (!trunk.current) return;
    const now = performance.now();
    const list = [];
    shown.forEach((s, c) => {
      s.scale = reduced ? (s.gone ? 0 : 1) : damp(s.scale, s.gone ? 0 : 1, s.gone ? 14 : 9, dt);
      if (s.gone && s.scale < 0.02) shown.delete(c);
      else list.push(c);
    });
    list.forEach((c, i) => {
      const s = shown.get(c);
      const m = maturity(s.tree, now);
      const pop = Math.sin(Math.min(1, s.scale) * Math.PI * 0.5);
      const [x, y] = cellXY(c);
      const X = wx(x);
      const Z = wx(y);
      const base = GROUND_H[WALK];
      const th = (0.25 + 0.45 * m) * pop;
      const tw = 0.06 + 0.08 * m;
      setInstance(trunk.current, i, X, base + th / 2, Z, tw, th, tw);
      const cw = (0.3 + 0.75 * m) * pop;
      const ch = (0.22 + 0.42 * m) * pop;
      setInstance(low.current, i, X, base + th + ch / 2 - 0.05, Z, cw, ch, cw);
      setInstance(top.current, i, X, base + th + ch + (0.12 + 0.12 * m) * pop - 0.08, Z, cw * 0.62, (0.2 + 0.18 * m) * pop, cw * 0.62);
      // the district's own trees stay dark under a layer too, so the new ones stand out
      const own = !s.tree.planted;
      color.copy(m < 0.5 ? sapling : (own ? owns : greens)[c % greens.length]);
      if (layer) color.lerp(grey, own ? 0.1 : 0.2);
      low.current.setColorAt(i, color);
      top.current.setColorAt(i, color.offsetHSL(0, 0, own ? 0.03 : 0.06));
    });
    [trunk.current, low.current, top.current].forEach((mesh) => finish(mesh, list.length));
  });

  const none = () => null;
  return (
    <>
      <instancedMesh ref={trunk} args={[null, null, 400]} frustumCulled={false} raycast={none}>
        <boxGeometry args={[1, 1, 1]} />
        <meshLambertMaterial color={palette.trunk} />
      </instancedMesh>
      <instancedMesh ref={low} args={[null, null, 400]} frustumCulled={false} raycast={none}>
        <boxGeometry args={[1, 1, 1]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
      <instancedMesh ref={top} args={[null, null, 400]} frustumCulled={false} raycast={none}>
        <boxGeometry args={[1, 1, 1]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
    </>
  );
}

/**
 * Rain running off: drops start where water is shed (the more a cell
 * sheds, the more start there), follow the drainage cell to cell, soak
 * into yards and tree pits as often as those absorb, and leave by the drains.
 */
function WaterFlow({ district, prep, result, palette, reduced }) {
  const ref = useRef();
  const COUNT = 300;
  const drops = useMemo(() => Array.from({ length: COUNT }, () => ({ c: -1, t: 0, life: 0 })), []);
  const pick = useMemo(() => {
    // cells weighted by the water they shed (roofs count at their downspout)
    const cum = [];
    let total = 0;
    for (let c = 0; c < N * N; c++) {
      if (district.kind[c] === BUILDING) continue;
      total += result.gen[c] + 0.0001;
      cum.push([total, c]);
    }
    prep.spout.forEach((s, bi) => {
      if (s < 0) return;
      const b = district.buildings[bi];
      total += b.w * b.d * result.gen[idx(b.x0, b.y0)];
      cum.push([total, s]);
    });
    return () => {
      const r = Math.random() * total;
      let lo = 0;
      let hi = cum.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid][0] < r) lo = mid + 1;
        else hi = mid;
      }
      return cum[lo][1];
    };
  }, [district, prep, result]);

  useFrame((_, dt) => {
    const mesh = ref.current;
    if (!mesh) return;
    const step = Math.min(dt, 0.05);
    drops.forEach((p, i) => {
      if (p.c < 0) {
        p.c = pick();
        p.t = Math.random();
        p.life = 0;
      }
      const flow = result.flow[p.c];
      const speed = reduced ? 0 : 1.4 + 1.2 * Math.log1p(flow);
      p.t += step * speed;
      p.life += step;
      while (p.t >= 1 && p.c >= 0) {
        p.t -= 1;
        const next = prep.down[p.c];
        if (next < 0 || Math.random() < result.absorb[next]) p.c = -1; // drained or soaked up
        else p.c = next;
      }
      if (p.c < 0 || p.life > 14) {
        p.c = -1;
        setInstance(mesh, i, 0, -5, 0, 0.001, 0.001, 0.001);
        return;
      }
      const [x0, y0] = cellXY(p.c);
      const n = prep.down[p.c];
      const [x1, y1] = n >= 0 ? cellXY(n) : [x0, y0];
      const x = wx(x0) + (x1 - x0) * p.t;
      const z = wx(y0) + (y1 - y0) * p.t;
      const fade = Math.min(1, p.life * 3);
      const s = 0.2 * fade;
      setInstance(mesh, i, x, GROUND_H[district.kind[p.c]] + 0.06, z, s, s * 0.5, s);
    });
    finish(mesh, COUNT);
  });

  return (
    <instancedMesh ref={ref} args={[null, null, COUNT]} frustumCulled={false} layers={FX_LAYER} raycast={() => null}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color={palette.water} transparent opacity={0.8} toneMapped={false} depthWrite={false} />
    </instancedMesh>
  );
}

/**
 * The breeze: puffs enter on the windward edges and ride the wind field
 * around the buildings, turning from warm to cool as they pass trees.
 */
function AirFlow({ district, prep, result, palette, reduced }) {
  const ref = useRef();
  const COUNT = 240;
  const { wind } = prep;
  const puffs = useMemo(() => Array.from({ length: COUNT }, () => ({ x: -1, y: -1, h: 0, life: 0, cool: 0 })), []);
  const warm = useMemo(() => new THREE.Color(palette.air), [palette]);
  const coolC = useMemo(() => new THREE.Color(palette.airCool), [palette]);
  const color = useMemo(() => new THREE.Color(), []);
  const spawn = (p, anywhere) => {
    // somewhere along the edges the wind blows in from (or anywhere, at first)
    if (anywhere) {
      p.x = Math.random() * N;
      p.y = Math.random() * N;
    } else if (Math.random() < Math.abs(wind.wx) / (Math.abs(wind.wx) + Math.abs(wind.wy))) {
      p.x = wind.wx > 0 ? 0.01 : N - 0.01;
      p.y = Math.random() * N;
    } else {
      p.x = Math.random() * N;
      p.y = wind.wy > 0 ? 0.01 : N - 0.01;
    }
    p.h = 0.5 + Math.random() * 0.9;
    p.life = 0;
    p.cool = 0;
  };
  useEffect(() => {
    puffs.forEach((p) => spawn(p, true));
  }, [puffs, prep]); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame((_, dt) => {
    const mesh = ref.current;
    if (!mesh) return;
    const step = reduced ? 0 : Math.min(dt, 0.05) * 3.2;
    puffs.forEach((p, i) => {
      const u = sample(wind.u, p.x, p.y, district.kind);
      const v = sample(wind.v, p.x, p.y, district.kind);
      const solid = (x, y) => {
        const cx = Math.floor(x);
        const cy = Math.floor(y);
        return cx >= 0 && cy >= 0 && cx < N && cy < N && district.kind[idx(cx, cy)] === BUILDING;
      };
      // a puff that would enter a building slides along its wall instead
      if (!solid(p.x + u * step, p.y + v * step)) {
        p.x += u * step;
        p.y += v * step;
      } else if (!solid(p.x + u * step, p.y)) p.x += u * step;
      else if (!solid(p.x, p.y + v * step)) p.y += v * step;
      p.life += step;
      const out = p.x < 0 || p.y < 0 || p.x >= N || p.y >= N;
      if (out || p.life > 80) {
        spawn(p, false);
        return;
      }
      const here = sample(result.cool, p.x, p.y, district.kind);
      p.cool = damp(p.cool, clamp(here / 1.6, 0, 1), 4, step / 3.2);
      const fade = Math.min(1, p.life * 1.5);
      const len = (0.25 + 0.3 * Math.min(1.4, Math.hypot(u, v))) * fade;
      // a short streak along the way the air moves
      setInstance(mesh, i, p.x - N / 2, p.h, p.y - N / 2, len, 0.07 * fade, 0.07 * fade, -Math.atan2(v, u));
      mesh.setColorAt(i, color.copy(warm).lerp(coolC, p.cool));
    });
    finish(mesh, COUNT);
  });

  return (
    <instancedMesh ref={ref} args={[null, null, COUNT]} frustumCulled={false} layers={FX_LAYER} raycast={() => null}>
      <boxGeometry args={[1, 1, 1]} />
      <meshBasicMaterial color="#ffffff" transparent opacity={0.7} toneMapped={false} depthWrite={false} />
    </instancedMesh>
  );
}

/** The cell under the pointer: an outline, green where a tree can go. */
function Cursor({ hover, district, trees, palette, budget }) {
  const ref = useRef();
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), []);
  useEffect(() => () => edges.dispose(), [edges]);
  let ok = false;
  let box = null;
  if (hover !== null) {
    const k = district.kind[hover];
    const [x, y] = cellXY(hover);
    if (k === BUILDING) {
      const b = district.buildings[district.bldgAt[hover]];
      box = [wx(b.x0) + (b.w - 1) / 2, wx(b.y0) + (b.d - 1) / 2, b.w, b.d, b.floors * FLOOR + 0.3];
    } else {
      box = [wx(x), wx(y), 1, 1, GROUND_H[k] + 0.02];
      ok = trees.has(hover) || (PLANTABLE[k] && budget >= TREE_COST);
    }
  }
  return (
    <lineSegments ref={ref} geometry={edges} layers={FX_LAYER} visible={!!box} raycast={() => null}
      position={box ? [box[0], box[4] / 2, box[1]] : [0, 0, 0]} scale={box ? [box[2], box[4], box[3]] : [1, 1, 1]}>
      <lineBasicMaterial color={ok ? palette.hover : palette.deny} />
    </lineSegments>
  );
}

/**
 * Orthographic camera on a turntable: drag (mouse) or the buttons turn it.
 * It holds still otherwise, so the cell under a resting pointer stays the
 * one that is outlined.
 */
function Turntable({ turn, reduced }) {
  const { camera, size, gl } = useThree();
  const s = useRef({ az: Math.PI / 4, drag: 0, dragging: false, lastX: 0 }).current;
  useEffect(() => {
    const el = gl.domElement;
    const down = (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      s.dragging = true;
      s.lastX = e.clientX;
    };
    const move = (e) => {
      if (!s.dragging) return;
      s.drag -= (e.clientX - s.lastX) * 0.008;
      s.lastX = e.clientX;
    };
    const up = () => {
      s.dragging = false;
    };
    el.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      el.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [gl, s]);
  useEffect(() => {
    // the district's diagonal across the narrower of the two directions
    const span = N * 1.42;
    camera.zoom = Math.min(size.width / span, (size.height / (span * 0.62)) * 0.92);
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  useFrame((_, dt) => {
    const goal = Math.PI / 4 + turn * (Math.PI / 2) + s.drag;
    s.az = reduced ? goal : damp(s.az, goal, 6, dt);
    const el = 0.62;
    const d = 60;
    camera.position.set(d * Math.cos(el) * Math.sin(s.az), d * Math.sin(el), d * Math.cos(el) * Math.cos(s.az));
    camera.lookAt(0, 0.6, 0);
  });
  return null;
}

function Scene({ city, layer, palette, turn, hover, setHover, reduced, onAct }) {
  const { district, prep, trees, result, maturity, budget } = city;
  // pointer events on anything standing on a cell resolve to that cell
  const onCell = (resolve) => ({
    onPointerMove: (e) => {
      e.stopPropagation();
      const c = resolve(e);
      if (c !== null) setHover(c);
    },
    onPointerOut: () => setHover(null),
    onClick: (e) => {
      e.stopPropagation();
      if (!isRealClick(e)) return;
      const c = resolve(e);
      if (c !== null) onAct(c, e.point);
    },
  });
  return (
    <>
      <Turntable turn={turn} reduced={reduced} />
      <ambientLight intensity={0.75} />
      <directionalLight position={[-8, 14, -6]} intensity={1.15} />
      <directionalLight position={[10, 6, 8]} intensity={0.35} />
      <Ground district={district} palette={palette} layer={layer} result={result} onCell={onCell} />
      <Markings district={district} palette={palette} />
      <Buildings district={district} palette={palette} layer={layer} result={result} onCell={onCell} />
      <Trees trees={trees} maturity={maturity} palette={palette} layer={layer} reduced={reduced} />
      {layer === "water" && <WaterFlow district={district} prep={prep} result={result} palette={palette} reduced={reduced} />}
      {layer === "heat" && <AirFlow district={district} prep={prep} result={result} palette={palette} reduced={reduced} />}
      <Cursor hover={hover} district={district} trees={trees} palette={palette} budget={budget} />
    </>
  );
}

// ── the panel ───────────────────────────────────────────────────────────

const sign = (v, digits = 1) => `${v > 0 ? "+" : v < 0 ? "-" : "±"}${Math.abs(v).toFixed(digits)}`;

function Stat({ icon, name, label, value, delta, good, vs }) {
  return (
    <div className="cg-stat" title={label}>
      <PxIcon name={icon} />
      <span className="cg-stat__name">{name}</span>
      <span className="cg-stat__value">{value}</span>
      {delta !== undefined && <span className={`cg-stat__delta${good ? " is-good" : ""}`}>{delta}</span>}
      {vs && <span className="cg-stat__vs">{vs}</span>}
    </div>
  );
}

function IconButton({ icon, label, active, onClick, children, disabled, progress, className = "" }) {
  const busy = progress !== undefined;
  return (
    <button
      type="button"
      className={`cg-btn${active ? " is-on" : ""}${busy ? " is-busy" : ""}${className ? ` ${className}` : ""}`}
      style={busy ? { "--p": progress } : undefined}
      title={label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : !!active}
      onClick={onClick}
      disabled={disabled}
    >
      <PxIcon name={icon} scale={2} />
      {children && <span className="cg-btn__text">{children}</span>}
    </button>
  );
}

// each goal's change from the district as it was, as the stats show it
// (`fine` gives the extra digit a close comparison needs)
const CHANGE = {
  heat: (r, b, fine) => `${sign(r.streetTemp - b.streetTemp, fine ? 2 : 1)}°`,
  water: (r, b, fine) => `${sign(b.runoff ? (r.runoff / b.runoff - 1) * 100 : 0, fine ? 1 : 0)}%`,
  access: (r, b, fine) => sign((r.near - b.near) * 100, fine ? 1 : 0),
};

function describe(city, c, verb) {
  const { district, trees, result } = city;
  const k = district.kind[c];
  if (k === BUILDING) {
    const b = district.buildings[district.bldgAt[c]];
    const who = b.residents ? `${b.residents} RESIDENTS · ${Math.round(result.buildingAccess[b.id] * 100)}% ACCESS` : b.use.toUpperCase();
    return { text: `${b.floors}-STOREY ${b.use === "house" ? "HOUSE" : "BUILDING"} · ${who}`, act: null };
  }
  const t = trees.get(c);
  const temp = `${result.temp[c].toFixed(1)}°C`;
  if (t) return { text: `${t.planted ? "YOUR TREE" : "TREE"} · ${temp}`, act: t.planted ? `${verb} TO REMOVE (+$${TREE_COST})` : `${verb} TO CUT DOWN` };
  const name = KIND_NAMES[k].toUpperCase();
  const water = result.flow[c] > 0.05 ? ` · ${result.flow[c].toFixed(1)} M³ RUNS PAST` : "";
  if (!PLANTABLE[k]) return { text: `${name} · ${temp}${water}`, act: "NO TREES ON THE ROAD" };
  if (city.budget < TREE_COST) return { text: `${name} · ${temp}${water}`, act: "BUDGET SPENT: REMOVE ONE OF YOUR TREES" };
  return { text: `${name} · ${temp}${water}`, act: `${verb} TO PLANT ($${TREE_COST})` };
}

/** The tree game, in the dark (Research) or light (About) look. */
/**
 * The free spot nearest a tap, within about a cell of it: on a phone a cell
 * is smaller than a fingertip, so a tap that lands on a road or a wall still
 * plants beside it. Null when there is none.
 */
function nearestSpot(district, trees, point) {
  const px = point.x + N / 2;
  const pz = point.z + N / 2;
  let best = null;
  let bestD = 1.6;
  for (let y = Math.floor(pz) - 1; y <= Math.floor(pz) + 1; y++) {
    for (let x = Math.floor(px) - 1; x <= Math.floor(px) + 1; x++) {
      if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const c = idx(x, y);
      if (!PLANTABLE[district.kind[c]] && !trees.has(c)) continue;
      const d = Math.hypot(x + 0.5 - px, y + 0.5 - pz);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
  }
  return best;
}

export default function CityGame({ theme = "dark", title = "Why our decisions matter? · Example of tree decisions", height }) {
  const reduced = useReducedMotion();
  const coarse = useCoarsePointer();
  const city = useCity(reduced);
  const palette = THEMES[theme];
  const [layer, setLayer] = useState(null);
  const [turn, setTurn] = useState(0);
  const [hover, setHoverState] = useState(null);
  // the last cell outlined, as of the last pointer event (ahead of the next
  // render) and kept through the stray pointer-out a click can bring
  const lastHover = useRef(null);
  const setHover = (c) => {
    if (c !== null) lastHover.current = c;
    setHoverState(c);
  };
  const [settings, setSettings] = useState(false);
  const [flash, setFlash] = useState(null);
  const flashTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(flashTimer.current), []);
  const { result, base, budget, trees, plan } = city;
  const say = (what) => {
    setFlash(what);
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), 1600);
  };

  const act = (hit, point) => {
    // a mouse click acts on the outlined cell: the click's own ray can land a
    // fraction of a pixel away from the last move's, across a kerb onto the road
    const was = lastHover.current;
    const [hx, hy] = cellXY(hit);
    let c = !coarse && was !== null && Math.max(Math.abs((was % N) - hx), Math.abs(Math.floor(was / N) - hy)) <= 1 ? was : hit;
    if (coarse && point && !trees.has(c) && !PLANTABLE[city.district.kind[c]]) c = nearestSpot(city.district, trees, point) ?? c;
    if (coarse) setHover(c); // no hovering on a touch screen: the tap shows what is there
    const t = trees.get(c);
    if (t) city.remove(c);
    else if (!city.plant(c)) say(PLANTABLE[city.district.kind[c]] ? "budget" : "spot");
  };

  // the optimizer works for the goal of the layer that is on: another layer
  // ends what it was doing and brings the visitor's own trees back
  const thinking = plan && plan.state === "thinking";
  const pickLayer = (id) => {
    if (thinking) city.endPlan();
    else if (plan && plan.state === "auto") city.backToMine();
    setLayer(layer === id ? null : id);
  };
  const onOptimize = () => {
    if (thinking) city.endPlan();
    else if (plan && plan.state === "auto") city.backToMine();
    else if (!layer) say("layer");
    else city.runPlan(layer);
  };
  const goalName = (id) => LAYERS.find((l) => l.id === id).name;
  const optLabel = thinking
    ? "Stop optimizing"
    : plan && plan.state === "auto"
      ? "Back to your trees"
      : layer
        ? `Optimize for ${goalName(layer).toLowerCase()}`
        : "Optimize: turn on a layer first";
  const settled = plan && plan.cells && !thinking ? plan : null;
  const statOf = (id) => {
    const fine = settled && settled.goal === id;
    const delta = CHANGE[id](result, base, fine);
    if (!fine) return { delta };
    return { delta, vs: settled.state === "auto" ? `YOURS ${CHANGE[id](settled.mineResult, base, true)}` : `OPT ${CHANGE[id](settled.autoResult, base, true)}` };
  };

  const planted = [...trees.values()].filter((t) => t.planted).length;
  const dT = result.streetTemp - base.streetTemp;
  const dR = base.runoff ? (result.runoff / base.runoff - 1) * 100 : 0;
  const dA = (result.near - base.near) * 100;
  const verb = coarse ? "TAP" : "CLICK";
  const info = hover !== null ? describe(city, hover, verb) : null;
  const legend = layer ? LAYERS.find((l) => l.id === layer) : null;
  const FLASH = {
    budget: "BUDGET SPENT: REMOVE ONE OF YOUR TREES TO PLANT ANOTHER",
    spot: "TREES GO ON SIDEWALKS, PLAZAS, PARKING AND YARDS",
    layer: "TURN ON A LAYER FIRST: OPTIMIZE WORKS ON ONE GOAL AT A TIME",
  };
  // how the optimized plan compares with the visitor's, for the line under the map
  const verdict = () => {
    const { goal } = settled;
    const auto = CHANGE[goal](settled.autoResult, base, true);
    const mine = CHANGE[goal](settled.mineResult, base, true);
    const unit = goal === "access" ? " PTS" : "";
    const tail = `${goalName(goal)} ${auto}${unit} VS YOURS ${mine}${unit}`;
    const gainAuto = GOALS[goal](base) - GOALS[goal](settled.autoResult);
    const gainMine = GOALS[goal](base) - GOALS[goal](settled.mineResult);
    if (gainAuto <= gainMine + 1e-9) return { lead: "THE ALGORITHM COULD NOT BEAT YOUR ALLOCATION", tail };
    if (gainMine <= 1e-9) return { lead: "ALGORITHM FOUND A BETTER ALLOCATION THAN YOURS", tail };
    const x = gainAuto / gainMine;
    return { lead: `ALGORITHM FOUND AN ALLOCATION ${x < 10 ? x.toFixed(1) : Math.round(x)}X BETTER THAN YOURS`, tail };
  };
  let hint;
  if (flash) hint = <strong>{FLASH[flash]}</strong>;
  else if (thinking) hint = <span className="cg-hint__lead is-rainbow">ALGORITHM IS SEARCHING FOR OPTIMAL ALLOCATION...</span>;
  else if (settled && settled.state === "auto") {
    const v = verdict();
    hint = (
      <>
        <span className="cg-hint__lead">{v.lead}</span>
        <span className="cg-hint__tail">{v.tail}</span>
      </>
    );
  } else if (info)
    hint = (
      <>
        <span>{info.text}</span>
        {info.act && <strong>{info.act}</strong>}
      </>
    );
  else if (settled && settled.goal === layer) {
    const unit = settled.goal === "access" ? " PTS" : "";
    hint = (
      <>
        <span>YOUR TREES · {goalName(settled.goal)} {CHANGE[settled.goal](settled.mineResult, base, true)}{unit}</span>
        <strong>OPTIMIZED {CHANGE[settled.goal](settled.autoResult, base, true)}{unit}</strong>
      </>
    );
  } else if (budget < TREE_COST && planted)
    hint = (
      <>
        <span>ALL ${BUDGET} PLANTED</span>
        <strong>{layer ? `OPTIMIZE FOR ${goalName(layer)}: CAN THE ALGORITHM BEAT YOU?` : "TURN ON A LAYER, THEN OPTIMIZE"}</strong>
      </>
    );
  else
    hint = (
      <span>
        {coarse
          ? "Tap a sidewalk, plaza, parking space or yard to plant a tree · tap a tree to remove it"
          : "Click a sidewalk, plaza, parking space or yard to plant a tree · click a tree to remove it · drag to turn"}
      </span>
    );
  const heat = statOf("heat");
  const water = statOf("water");
  const access = statOf("access");

  return (
    <div className={`cg cg--${theme}`} onContextMenu={(e) => e.preventDefault()}>
      <Stage
        title={title}
        status={`${planted} PLANTED`}
        height={height || "var(--slide-stage-h, 420px)"}
        background={palette.bg}
        className="cg-stage"
        ahead="400% 0px 400% 0px"
        camera={{ position: [30, 30, 30], zoom: 20, near: 0.1, far: 200 }}
        hud={
          <>
            <div className="rs-hud__tl cg-hud__tl">
              <Stat icon="temp" name="STREETS" label="Average street temperature, and the change from the trees you planted" value={`${result.streetTemp.toFixed(1)}°C`} {...heat} good={dT < -0.05} />
              <Stat icon="drop" name="RUNOFF" label="Storm runoff leaving the district, and the change" value={`${Math.round(result.runoff)} m³`} {...water} good={dR < -0.5} />
              <Stat icon="walk" name="NEAR TREES" label="Residents within a short walk of trees, and the change" value={`${Math.round(result.near * 100)}%`} {...access} good={dA > 0.5} />
            </div>
            <div className="rs-hud__tr cg-hud__tr">
              {(plan || budget < TREE_COST) && (
                <span className="cg-auto">
                  <IconButton icon="auto" label={optLabel} active={!!plan && plan.state !== "mine"} onClick={onOptimize} progress={thinking ? plan.progress : undefined} className="cg-btn--rainbow">
                    Optimize
                  </IconButton>
                </span>
              )}
              <span className={`cg-budget${flash === "budget" ? " is-flash" : ""}`} title="Each tree costs $20">
                <PxIcon name="tree" /> ${budget}
              </span>
            </div>
            {legend && (
              <div className="rs-hud__bl cg-legend">
                <div className="rs-steps">
                  <span className="rs-steps__name">{legend.name}</span>
                  <span className="rs-steps__row">
                    {RAMPS[layer].map((c) => (
                      <i key={c} style={{ background: c }} />
                    ))}
                  </span>
                  <span className="rs-steps__ends">
                    <span>{legend.lo}</span>
                    <span>{legend.hi}</span>
                  </span>
                </div>
              </div>
            )}
            {settings && (
              <div className="cg-settings" style={{ pointerEvents: "auto" }}>
                <label className="cg-slider">
                  <span>WIND FROM</span>
                  <input type="range" min={0} max={345} step={15} value={city.wind} onChange={(e) => city.setWind(Number(e.target.value))} />
                  <span>{city.wind}°</span>
                </label>
                <label className="cg-slider">
                  <span>STORM</span>
                  <input type="range" min={10} max={60} step={5} value={city.rain} onChange={(e) => city.setRain(Number(e.target.value))} />
                  <span>{city.rain} MM</span>
                </label>
                <p className="cg-settings__note">{CELL_M} m cells · trees grow over {GROW_MS / 1000} s · ${TREE_COST} each</p>
              </div>
            )}
          </>
        }
        controls={
          <div className="cg-bar">
            <p className={`cg-bar__hint${flash ? " is-flash" : ""}`} aria-live="polite">
              {hint}
            </p>
            <div className="cg-bar__group" role="group" aria-label="Layers">
              {LAYERS.map((l) => (
                <IconButton key={l.id} icon={l.icon} label={`${l.name.toLowerCase()} layer`} active={layer === l.id} onClick={() => pickLayer(l.id)}>
                  {l.label}
                </IconButton>
              ))}
            </div>
            <div className="cg-bar__group" role="group" aria-label="View">
              <IconButton icon="turn-l" label="Turn left" onClick={() => setTurn((t) => t - 1)} />
              <IconButton icon="turn-r" label="Turn right" onClick={() => setTurn((t) => t + 1)} />
              <IconButton icon="reset" label="Start over" onClick={city.reset} />
              <IconButton icon="dice" label="Another district" onClick={() => city.setSeed((s) => s + 1)} />
              <IconButton icon="sliders" label="Wind and storm" active={settings} onClick={() => setSettings((v) => !v)} />
            </div>
          </div>
        }
      >
        <Scene city={city} layer={layer} palette={palette} turn={turn} hover={hover} setHover={setHover} reduced={reduced} onAct={act} />
      </Stage>
    </div>
  );
}
