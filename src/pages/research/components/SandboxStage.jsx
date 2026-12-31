import React, { useEffect, useMemo, useRef, useState } from "react";
import { PxIcon } from "../../../components/PxIcon";
import { useFrame, useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { Stage, HudStat, PixelButton, PixelSlider } from "./Stage";
import { FX_LAYER, isRealClick } from "../lib/pixel";
import { damp, useCoarsePointer, useReducedMotion } from "../lib/utils";

// A 3D port of the About page's tree-decision game (src/pages/about/Game.js).
// The world, budget, controls and the three simulations follow that file;
// only the rendering is new. Game.js itself is untouched.

const TREE_COST = 20;
const INITIAL_BUDGET = 200;

function useSandboxModel() {
  const [player, setPlayer] = useState({ x: 0, y: 0 });
  const [tiles, setTiles] = useState(new Map());
  const [selectedMode, setSelectedMode] = useState("plant"); // "plant" | "build" | "cut"
  const [score, setScore] = useState({ planted: 0, cut: 0, built: 0, demolished: 0 });
  const [budget, setBudget] = useState(INITIAL_BUDGET);
  const [layer, setLayer] = useState(null); // "lst" | "runoff" | "access" | null
  const [lstParams, setLstParams] = useState({
    windDirection: 45,
    windAmplitude: 0.5,
    coolingDecay: 0.05,
    heatIntensity: 4.0,
  });
  const [runoffParams, setRunoffParams] = useState({ slopeDirection: 135, infiltrationRate: 0.7 });
  const [accessParams, setAccessParams] = useState({ baseRadius: 5 });

  // 11x11 starting tiles with 5 random buildings, never on the start tile.
  useEffect(() => {
    const initialTiles = new Map();
    for (let x = -5; x <= 5; x++) {
      for (let y = -5; y <= 5; y++) {
        initialTiles.set(`${x},${y}`, { x, y, hasTree: false, treeAge: 0, hasBuilding: false });
      }
    }
    const candidates = Array.from(initialTiles.keys()).filter((k) => k !== "0,0");
    candidates.sort(() => Math.random() - 0.5);
    candidates.slice(0, 5).forEach((key) => {
      initialTiles.set(key, { ...initialTiles.get(key), hasBuilding: true });
    });
    setTiles(initialTiles);
  }, []);

  // Keep a 5-tile margin of world around the player as it moves.
  useEffect(() => {
    setTiles((prev) => {
      let added = false;
      const next = new Map(prev);
      for (let x = player.x - 5; x <= player.x + 5; x++) {
        for (let y = player.y - 5; y <= player.y + 5; y++) {
          const key = `${x},${y}`;
          if (!next.has(key)) {
            next.set(key, { x, y, hasTree: false, treeAge: 0, hasBuilding: false });
            added = true;
          }
        }
      }
      return added ? next : prev;
    });
  }, [player]);

  const simData = useMemo(() => {
    const calculateDistanceToNearest = (x, y, targetSet) => {
      if (targetSet.size === 0) return Infinity;
      let minDist = Infinity;
      targetSet.forEach((key) => {
        const [tx, ty] = key.split(",").map(Number);
        minDist = Math.min(minDist, Math.sqrt((x - tx) ** 2 + (y - ty) ** 2));
      });
      return minDist;
    };

    const calculateWindMultiplier = (x, y, center, amplitude, windDirectionDeg) => {
      const windDirectionRad = windDirectionDeg * (Math.PI / 180);
      const dx = x - center.x;
      const dy = center.y - y;
      if (dx === 0 && dy === 0) return 1.0;
      const theta = Math.atan2(dy, dx) - windDirectionRad;
      return 1.0 + amplitude * Math.cos(theta);
    };

    const runLST = () => {
      const T_BASE = 30.0;
      const C_BASE = 1.0;
      const C_SIZE_SAPLING = 0.3;
      const C_SIZE_MATURE = 0.7;
      const K_HEAT_DECAY = 0.1;
      const saplingTiles = new Set();
      const matureTiles = new Set();
      const buildingTiles = new Set();
      tiles.forEach((tile, key) => {
        if (tile.hasTree) {
          if (tile.treeAge === 1) saplingTiles.add(key);
          else matureTiles.add(key);
        }
        if (tile.hasBuilding) buildingTiles.add(key);
      });
      const coolingData = (treeSet, sizeCoeff) => {
        if (treeSet.size === 0) return { center: null, iMax: 0 };
        let totalX = 0;
        let totalY = 0;
        treeSet.forEach((key) => {
          const [x, y] = key.split(",").map(Number);
          totalX += x;
          totalY += y;
        });
        return {
          center: { x: totalX / treeSet.size, y: totalY / treeSet.size },
          iMax: C_BASE + sizeCoeff * Math.sqrt(treeSet.size),
        };
      };
      const sapling = coolingData(saplingTiles, C_SIZE_SAPLING);
      const mature = coolingData(matureTiles, C_SIZE_MATURE);
      const map = new Map();
      let totalCooling = 0;
      let cellCount = 0;
      tiles.forEach((tile, key) => {
        let cool = 0;
        let heat = 0;
        if (saplingTiles.size > 0) {
          const dist = calculateDistanceToNearest(tile.x, tile.y, saplingTiles);
          if (tile.hasTree && tile.treeAge === 1) cool += sapling.iMax;
          else if (dist !== Infinity && sapling.center) {
            cool +=
              sapling.iMax *
              Math.exp(-lstParams.coolingDecay * dist) *
              calculateWindMultiplier(tile.x, tile.y, sapling.center, lstParams.windAmplitude, lstParams.windDirection);
          }
        }
        if (matureTiles.size > 0) {
          const dist = calculateDistanceToNearest(tile.x, tile.y, matureTiles);
          if (tile.hasTree && tile.treeAge > 1) cool += mature.iMax;
          else if (dist !== Infinity && mature.center) {
            cool +=
              mature.iMax *
              Math.exp(-lstParams.coolingDecay * dist) *
              calculateWindMultiplier(tile.x, tile.y, mature.center, lstParams.windAmplitude, lstParams.windDirection);
          }
        }
        if (buildingTiles.size > 0) {
          const dist = calculateDistanceToNearest(tile.x, tile.y, buildingTiles);
          if (tile.hasBuilding) heat = lstParams.heatIntensity;
          else if (dist !== Infinity) heat = lstParams.heatIntensity * Math.exp(-K_HEAT_DECAY * dist);
        }
        map.set(key, T_BASE + heat - cool);
        totalCooling += cool;
        cellCount++;
      });
      return { map, avgCooling: cellCount > 0 ? totalCooling / cellCount : 0 };
    };

    const runAccess = () => {
      const baseRadius = accessParams.baseRadius;
      const visited = new Set();
      const clusters = [];
      tiles.forEach((tile, key) => {
        if (!tile.hasTree || visited.has(key)) return;
        const cluster = { cells: [], size: 0, maxRadius: 0 };
        const queue = [{ x: tile.x, y: tile.y }];
        visited.add(key);
        cluster.cells.push({ x: tile.x, y: tile.y });
        while (queue.length > 0) {
          const curr = queue.pop();
          [[0, 1], [0, -1], [1, 0], [-1, 0]].forEach(([dx, dy]) => {
            const nx = curr.x + dx;
            const ny = curr.y + dy;
            const nKey = `${nx},${ny}`;
            const n = tiles.get(nKey);
            if (n && n.hasTree && !visited.has(nKey)) {
              visited.add(nKey);
              queue.push({ x: nx, y: ny });
              cluster.cells.push({ x: nx, y: ny });
            }
          });
        }
        cluster.size = cluster.cells.length;
        cluster.maxRadius = baseRadius + Math.floor(Math.sqrt(cluster.size));
        clusters.push(cluster);
      });
      const map = new Map();
      let buildingAccessSum = 0;
      let buildingCount = 0;
      tiles.forEach((tile, key) => {
        if (tile.hasTree) {
          map.set(key, 1.0);
          return;
        }
        let maxScore = 0;
        clusters.forEach((cluster) => {
          let minDistSq = Infinity;
          cluster.cells.forEach((gc) => {
            const d2 = (tile.x - gc.x) ** 2 + (tile.y - gc.y) ** 2;
            if (d2 < minDistSq) minDistSq = d2;
          });
          const dist = Math.sqrt(minDistSq);
          if (dist < cluster.maxRadius) {
            const s = 1.0 - (dist / cluster.maxRadius) ** 2;
            if (s > maxScore) maxScore = s;
          }
        });
        map.set(key, maxScore);
        if (tile.hasBuilding) {
          buildingAccessSum += maxScore;
          buildingCount++;
        }
      });
      return { map, avgAccess: buildingCount > 0 ? buildingAccessSum / buildingCount : 0 };
    };

    const runRunoff = () => {
      const R_URBAN = 1.0;
      const R_BUILDING = 1.5;
      const R_GREEN = 0.2;
      const rad = runoffParams.slopeDirection * (Math.PI / 180);
      const flowVecX = Math.cos(rad);
      const flowVecY = -Math.sin(rad);
      const infiltration = runoffParams.infiltrationRate;
      const cellsArray = [];
      tiles.forEach((tile, key) => {
        const s = tile.x * flowVecX + tile.y * flowVecY;
        let gen = R_URBAN;
        if (tile.hasTree) gen = R_GREEN;
        if (tile.hasBuilding) gen = R_BUILDING;
        cellsArray.push({ key, x: tile.x, y: tile.y, score: s, runoffAccum: gen, tempInflow: 0, hasTree: tile.hasTree, hasBuilding: tile.hasBuilding });
      });
      cellsArray.sort((a, b) => a.score - b.score);
      const routeFlow = (cells) => {
        const byKey = new Map(cells.map((c) => [c.key, c]));
        cells.forEach((item) => {
          let totalWater = item.runoffAccum + item.tempInflow;
          if (item.hasTree) totalWater *= 1.0 - infiltration;
          item.runoffAccum = totalWater;
          const neighbors = [];
          let totalWeight = 0;
          for (let dx = -1; dx <= 1; dx++) {
            for (let dy = -1; dy <= 1; dy++) {
              if (dx === 0 && dy === 0) continue;
              const nx = item.x + dx;
              const ny = item.y + dy;
              const neighborScore = nx * flowVecX + ny * flowVecY;
              if (neighborScore > item.score) {
                const diff = neighborScore - item.score;
                const neighborItem = byKey.get(`${nx},${ny}`);
                if (neighborItem) neighbors.push({ item: neighborItem, weight: diff });
                totalWeight += diff;
              }
            }
          }
          if (neighbors.length > 0 && totalWeight > 0) {
            neighbors.forEach((n) => {
              n.item.tempInflow += totalWater * (n.weight / totalWeight);
            });
          }
        });
      };
      routeFlow(cellsArray);
      const cellsNoTrees = cellsArray.map((item) => ({
        ...item,
        runoffAccum: item.hasBuilding ? R_BUILDING : R_URBAN,
        tempInflow: 0,
      }));
      routeFlow(cellsNoTrees);
      let totalReduction = 0;
      cellsArray.forEach((item, idx) => {
        totalReduction += cellsNoTrees[idx].runoffAccum - item.runoffAccum;
      });
      const map = new Map();
      cellsArray.forEach((item) => map.set(item.key, item.runoffAccum));
      return { map, avgReduction: cellsArray.length > 0 ? totalReduction / cellsArray.length : 0 };
    };

    return { lst: runLST(), access: runAccess(), runoff: runRunoff() };
  }, [tiles, lstParams, runoffParams, accessParams]);

  // Double-click (or tap) on a tile.
  const act = (x, y) => {
    const key = `${x},${y}`;
    const tile = tiles.get(key);
    if (!tile) return;
    if (selectedMode === "cut") {
      remove(x, y);
      return;
    }
    const next = new Map(tiles);
    if (selectedMode === "plant" && !tile.hasTree && !tile.hasBuilding && budget >= TREE_COST) {
      next.set(key, { ...tile, hasTree: true, treeAge: 1 });
      setScore((s) => ({ ...s, planted: s.planted + 1 }));
      setBudget((b) => b - TREE_COST);
      setTiles(next);
    } else if (selectedMode === "build" && !tile.hasBuilding && !tile.hasTree) {
      next.set(key, { ...tile, hasBuilding: true });
      setScore((s) => ({ ...s, built: s.built + 1 }));
      setTiles(next);
    }
  };

  // Right-click on a tile: cut a tree or demolish a building.
  const remove = (x, y) => {
    const key = `${x},${y}`;
    const tile = tiles.get(key);
    if (!tile) return;
    const next = new Map(tiles);
    if (tile.hasTree) {
      next.set(key, { ...tile, hasTree: false, treeAge: 0 });
      setScore((s) => ({ ...s, cut: s.cut + 1 }));
      setTiles(next);
    } else if (tile.hasBuilding) {
      next.set(key, { ...tile, hasBuilding: false });
      setScore((s) => ({ ...s, demolished: s.demolished + 1 }));
      setTiles(next);
    }
  };

  const growTrees = () => {
    let grown = false;
    const next = new Map(tiles);
    tiles.forEach((tile, key) => {
      if (tile.hasTree && tile.treeAge < 3) {
        next.set(key, { ...tile, treeAge: tile.treeAge + 1 });
        grown = true;
      }
    });
    if (grown) setTiles(next);
  };

  const move = (dx, dy) => setPlayer((p) => ({ x: p.x + dx, y: p.y + dy }));

  return {
    player, tiles, selectedMode, setSelectedMode, score, budget, layer, setLayer,
    lstParams, setLstParams, runoffParams, setRunoffParams, accessParams, setAccessParams,
    simData, act, remove, growTrees, move,
  };
}

// ── layer colours (same ramps as the 2D game) ───────────────────────────
function lstColor(lst) {
  const T_BASE = 30.0;
  const stops = [
    { t: T_BASE - 5, c: [74, 211, 74] },
    { t: T_BASE - 1, c: [195, 245, 167] },
    { t: T_BASE, c: [240, 240, 240] },
    { t: T_BASE + 1, c: [247, 150, 74] },
    { t: T_BASE + 5, c: [255, 87, 87] },
  ];
  const v = Math.max(stops[0].t, Math.min(lst, stops[4].t));
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (v >= a.t && v <= b.t) {
      const r = (v - a.t) / (b.t - a.t);
      return a.c.map((x, k) => Math.round(x + (b.c[k] - x) * r));
    }
  }
  return [240, 240, 240];
}
const runoffColor = (runoff) => {
  const r = Math.min(runoff / 10.0, 1.0);
  return [255 + (59 - 255) * r, 255 + (130 - 255) * r, 255 + (246 - 255) * r].map(Math.round);
};
const accessColor = (score, green) =>
  green ? [22, 163, 74] : [255 + (126 - 255) * score, 255 + (34 - 255) * score, 255 + (206 - 255) * score].map(Math.round);

const LEGENDS = {
  lst: { name: "LAND SURFACE TEMP", stops: ["#4ad34a", "#c3f5a7", "#f0f0f0", "#f7964a", "#ff5757"], lo: "COOL <25°C", hi: "HOT >35°C" },
  runoff: { name: "STORMWATER RUNOFF", stops: ["#ffffff", "#dbeafe", "#8db6f7", "#3b82f6", "#1e3a8a"], lo: "LOW", hi: "HIGH" },
  access: { name: "NATURE ACCESS", stops: ["#ffffff", "#e9d5ff", "#c084fc", "#9b4fdc", "#7e22ce"], lo: "NONE", hi: "EXCELLENT" },
};

// ── 3D ──────────────────────────────────────────────────────────────────
const R = 7; // tiles drawn around the player
const MAX = (2 * R + 1) ** 2;
const GROUND_A = new THREE.Color("#13241a");
const GROUND_B = new THREE.Color("#172c20");
const NEUTRAL = new THREE.Color("#9aa59d");

function windowTexture() {
  const c = document.createElement("canvas");
  c.width = 8;
  c.height = 12;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#26322b";
  ctx.fillRect(0, 0, 8, 12);
  ctx.fillStyle = "#cfeed6";
  [[1, 1], [5, 1], [1, 5], [5, 5], [1, 9], [5, 9]].forEach(([x, y]) => ctx.fillRect(x, y, 2, 2));
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function FollowCam({ player, reduced }) {
  const { camera, size } = useThree();
  const pos = useRef({ x: player.x, y: player.y, t: 0 });
  useEffect(() => {
    camera.zoom = Math.min(size.width / 17.5, size.height / 10.5);
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height]);
  useFrame((state, dt) => {
    const p = pos.current;
    p.x = damp(p.x, player.x, 7, dt);
    p.y = damp(p.y, player.y, 7, dt);
    const az = Math.PI / 4 + (reduced ? 0 : Math.sin(state.clock.elapsedTime * 0.2) * 0.05);
    const el = 0.62;
    const d = 30;
    camera.position.set(p.x + d * Math.cos(el) * Math.sin(az), d * Math.sin(el), p.y + d * Math.cos(el) * Math.cos(az));
    camera.lookAt(p.x, 0.3, p.y);
  });
  return null;
}

function SandboxScene({ model, coarse, reduced }) {
  const { tiles, player, layer, simData, selectedMode, act, remove } = model;
  const tileRef = useRef();
  const trunkRef = useRef();
  const crownRef = useRef();
  const topRef = useRef();
  const bldgRef = useRef();
  const hoverRef = useRef();
  const [hover, setHover] = useState(null);
  const tex = useMemo(windowTexture, []);
  useEffect(() => () => tex.dispose(), [tex]);

  const visible = useMemo(
    () => [...tiles.values()].filter((t) => Math.abs(t.x - player.x) <= R && Math.abs(t.y - player.y) <= R),
    [tiles, player]
  );
  const trees = useMemo(() => visible.filter((t) => t.hasTree && t.treeAge > 0), [visible]);
  const buildings = useMemo(() => visible.filter((t) => t.hasBuilding), [visible]);

  useEffect(() => {
    const d = new THREE.Object3D();
    const c = new THREE.Color();
    visible.forEach((t, i) => {
      d.position.set(t.x, -0.09, t.y);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      tileRef.current.setMatrixAt(i, d.matrix);
      const key = `${t.x},${t.y}`;
      let rgb = null;
      if (layer === "lst") rgb = lstColor(simData.lst.map.get(key) ?? 30);
      else if (layer === "runoff") rgb = runoffColor(simData.runoff.map.get(key) ?? 0);
      else if (layer === "access") rgb = accessColor(simData.access.map.get(key) ?? 0, t.hasTree);
      if (rgb) c.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace);
      else c.copy((t.x + t.y) % 2 === 0 ? GROUND_A : GROUND_B);
      tileRef.current.setColorAt(i, c);
    });
    tileRef.current.count = visible.length;
    tileRef.current.instanceMatrix.needsUpdate = true;
    if (tileRef.current.instanceColor) tileRef.current.instanceColor.needsUpdate = true;
    tileRef.current.computeBoundingSphere();

    // Trees grow in three stages, like the 2D sprites.
    trees.forEach((t, i) => {
      const age = Math.min(3, t.treeAge);
      const th = [0, 0.36, 0.5, 0.7][age];
      const tw = [0, 0.07, 0.11, 0.15][age];
      d.position.set(t.x, th / 2, t.y);
      d.scale.set(tw, th, tw);
      d.updateMatrix();
      trunkRef.current.setMatrixAt(i, d.matrix);
      const cw = [0, 0.26, 0.5, 0.8][age];
      const ch = [0, 0.14, 0.34, 0.46][age];
      d.position.set(t.x, th + ch / 2 - 0.04, t.y);
      d.scale.set(cw, ch, cw);
      d.updateMatrix();
      crownRef.current.setMatrixAt(i, d.matrix);
      crownRef.current.setColorAt(i, layer ? NEUTRAL : c.set(age === 1 ? "#7dff9a" : "#3fae45"));
      const tw2 = age === 3 ? 0.5 : age === 2 ? 0.28 : 0.01;
      d.position.set(t.x, th + ch - 0.02 + (age === 3 ? 0.13 : 0.08), t.y);
      d.scale.set(tw2, age >= 2 ? 0.2 : 0.01, tw2);
      d.updateMatrix();
      topRef.current.setMatrixAt(i, d.matrix);
      topRef.current.setColorAt(i, layer ? NEUTRAL : c.set("#7dff9a"));
    });
    [trunkRef, crownRef, topRef].forEach((r) => {
      r.current.count = trees.length;
      r.current.instanceMatrix.needsUpdate = true;
      if (r.current.instanceColor) r.current.instanceColor.needsUpdate = true;
      r.current.computeBoundingSphere();
    });

    buildings.forEach((t, i) => {
      d.position.set(t.x, 0.55, t.y);
      d.scale.set(0.72, 1.1, 0.72);
      d.updateMatrix();
      bldgRef.current.setMatrixAt(i, d.matrix);
      bldgRef.current.setColorAt(i, layer ? NEUTRAL : c.set("#ffffff"));
    });
    bldgRef.current.count = buildings.length;
    bldgRef.current.instanceMatrix.needsUpdate = true;
    if (bldgRef.current.instanceColor) bldgRef.current.instanceColor.needsUpdate = true;
    bldgRef.current.computeBoundingSphere();
  }, [visible, trees, buildings, layer, simData]);

  useFrame(() => {
    if (!hoverRef.current) return;
    hoverRef.current.visible = !!hover;
    if (hover) hoverRef.current.position.set(hover.x, 0.02, hover.y);
  });

  // Every mesh that sits on a tile routes its events to that tile.
  const handlers = (list) => ({
    onPointerMove: (e) => {
      e.stopPropagation();
      const t = list[e.instanceId];
      if (t && (!hover || hover.x !== t.x || hover.y !== t.y)) setHover({ x: t.x, y: t.y });
    },
    onPointerOut: () => setHover(null),
    onDoubleClick: (e) => {
      e.stopPropagation();
      const t = list[e.instanceId];
      if (t && !coarse) act(t.x, t.y);
    },
    onClick: (e) => {
      e.stopPropagation();
      const t = list[e.instanceId];
      if (t && coarse && isRealClick(e)) act(t.x, t.y);
    },
    onContextMenu: (e) => {
      e.stopPropagation();
      if (e.nativeEvent) e.nativeEvent.preventDefault();
      const t = list[e.instanceId];
      if (t) remove(t.x, t.y);
    },
  });

  const edge = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(0.98, 0.06, 0.98)), []);
  useEffect(() => () => edge.dispose(), [edge]);

  return (
    <>
      <FollowCam player={player} reduced={reduced} />
      <ambientLight intensity={0.6} />
      <directionalLight position={[-6, 12, 8]} intensity={1.3} />
      <directionalLight position={[8, 4, -6]} intensity={0.3} color="#b8c7ff" />

      <instancedMesh ref={tileRef} args={[null, null, MAX]} frustumCulled={false} {...handlers(visible)}>
        <boxGeometry args={[0.96, 0.18, 0.96]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
      <instancedMesh ref={trunkRef} args={[null, null, MAX]} frustumCulled={false} {...handlers(trees)}>
        <boxGeometry args={[1, 1, 1]} />
        <meshLambertMaterial color="#6b4a2b" />
      </instancedMesh>
      <instancedMesh ref={crownRef} args={[null, null, MAX]} frustumCulled={false} {...handlers(trees)}>
        <boxGeometry args={[1, 1, 1]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
      <instancedMesh ref={topRef} args={[null, null, MAX]} frustumCulled={false} {...handlers(trees)}>
        <boxGeometry args={[1, 1, 1]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
      <instancedMesh ref={bldgRef} args={[null, null, MAX]} frustumCulled={false} {...handlers(buildings)}>
        <boxGeometry args={[1, 1, 1]} />
        <meshLambertMaterial map={tex} color="#ffffff" />
      </instancedMesh>

      <lineSegments ref={hoverRef} geometry={edge} layers={FX_LAYER}>
        <lineBasicMaterial color="#7dff9a" />
      </lineSegments>

      {/* the player */}
      <group position={[player.x, 0, player.y]}>
        <mesh position={[0, 0.22, 0]}>
          <boxGeometry args={[0.26, 0.34, 0.2]} />
          <meshLambertMaterial color="#cfeed6" />
        </mesh>
        <mesh position={[0, 0.5, 0]}>
          <boxGeometry args={[0.22, 0.22, 0.22]} />
          <meshLambertMaterial color="#7dff9a" />
        </mesh>
        <Html position={[0, 0.95, 0]} center zIndexRange={[2, 0]} style={{ pointerEvents: "none" }}>
          <span className="rs-tag is-on">{selectedMode.toUpperCase()}</span>
        </Html>
      </group>
    </>
  );
}

// ── panel ───────────────────────────────────────────────────────────────
const LAYER_BUTTONS = [
  ["lst", "Temp", "#f7964a"],
  ["runoff", "Runoff", "#3b82f6"],
  ["access", "Access", "#c084fc"],
];

export function SandboxStage() {
  const model = useSandboxModel();
  const coarse = useCoarsePointer();
  const reduced = useReducedMotion();
  const [showParams, setShowParams] = useState(false);
  const hovered = useRef(false);
  const {
    player, selectedMode, setSelectedMode, score, budget, layer, setLayer, simData,
    lstParams, setLstParams, runoffParams, setRunoffParams, accessParams, setAccessParams, growTrees, move,
  } = model;

  // WASD / arrows move the player, 1 2 3 switch mode, while the pointer is
  // over the sandbox (so the keys don't also scroll the page).
  useEffect(() => {
    const onKey = (e) => {
      if (!hovered.current) return;
      const k = e.key.toLowerCase();
      const dirs = { w: [0, -1], arrowup: [0, -1], s: [0, 1], arrowdown: [0, 1], a: [-1, 0], arrowleft: [-1, 0], d: [1, 0], arrowright: [1, 0] };
      if (dirs[k]) {
        e.preventDefault();
        move(...dirs[k]);
      }
      if (k === "1") setSelectedMode("plant");
      if (k === "2") setSelectedMode("build");
      if (k === "3") setSelectedMode("cut");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [move, setSelectedMode]);

  const legend = layer ? LEGENDS[layer] : null;

  return (
    <div
      className="rs-sandbox3d"
      data-own-keys // the slide deck leaves the keys to us while hovered
      onPointerEnter={() => {
        hovered.current = true;
      }}
      onPointerLeave={() => {
        hovered.current = false;
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Stage
        title="Why our decisions matter? · Example of tree decisions"
        status="PLAY"
        height="var(--slide-stage-h, 420px)"
        hud={
          <>
            <div className="rs-hud__tl">
              <div className="rs-hud__name">SANDBOX · TREE DECISIONS</div>
              <div className="rs-hud__sub">
                POS ({player.x}, {player.y}) · {score.planted} PLANTED · {score.cut} CUT · {score.built} BUILT · {score.demolished} DEMOLISHED
              </div>
            </div>
            <div className="rs-hud__tr">
              <HudStat label="AVG COOLING" value={`${simData.lst.avgCooling.toFixed(2)}°C`} tone="#7dff9a" />
              <HudStat label="BUILDING ACCESS" value={simData.access.avgAccess.toFixed(2)} tone="#c084fc" />
              <HudStat label="RUNOFF REDUCTION" value={simData.runoff.avgReduction.toFixed(2)} tone="#60a5fa" />
              <HudStat label="BUDGET" value={`$${budget}`} tone={budget === 0 ? "#ff5f57" : "#ffd23f"} />
            </div>
            {legend && (
              <div className="rs-hud__bl">
                <div className="rs-steps">
                  <span className="rs-steps__name">{legend.name}</span>
                  <span className="rs-steps__row">
                    {legend.stops.map((c) => (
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
            {showParams && (
              <div className="rs-params" style={{ pointerEvents: "auto" }}>
                {layer === "lst" && (
                  <>
                    <PixelSlider label="WIND DIR" min={0} max={360} value={lstParams.windDirection} format={(v) => `${v}°`} onChange={(v) => setLstParams({ ...lstParams, windDirection: v })} />
                    <PixelSlider label="WIND" min={0} max={1} step={0.1} value={lstParams.windAmplitude} format={(v) => v.toFixed(1)} onChange={(v) => setLstParams({ ...lstParams, windAmplitude: v })} />
                    <PixelSlider label="DECAY" min={0.01} max={0.1} step={0.01} value={lstParams.coolingDecay} format={(v) => v.toFixed(2)} onChange={(v) => setLstParams({ ...lstParams, coolingDecay: v })} />
                    <PixelSlider label="HEAT" min={0} max={8} step={0.5} value={lstParams.heatIntensity} format={(v) => `${v.toFixed(1)}°`} onChange={(v) => setLstParams({ ...lstParams, heatIntensity: v })} />
                  </>
                )}
                {layer === "runoff" && (
                  <>
                    <PixelSlider label="SLOPE DIR" min={0} max={360} value={runoffParams.slopeDirection} format={(v) => `${v}°`} onChange={(v) => setRunoffParams({ ...runoffParams, slopeDirection: v })} />
                    <PixelSlider label="INFILTRATION" min={0.1} max={1} step={0.1} value={runoffParams.infiltrationRate} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setRunoffParams({ ...runoffParams, infiltrationRate: v })} />
                  </>
                )}
                {layer === "access" && (
                  <PixelSlider label="BASE RADIUS" min={2} max={15} value={accessParams.baseRadius} format={(v) => `${v} tiles`} onChange={(v) => setAccessParams({ ...accessParams, baseRadius: v })} />
                )}
                {!layer && <p className="rs-params__hint">Turn on a layer to tune its model.</p>}
              </div>
            )}
          </>
        }
        controls={
          <div className="rs-ctl">
            <div className="rs-ctl__row">
              <PixelButton active={selectedMode === "plant"} tone="#7dff9a" onClick={() => setSelectedMode("plant")}>
                Plant $20
              </PixelButton>
              <PixelButton active={selectedMode === "build"} tone="#cfeed6" onClick={() => setSelectedMode("build")}>
                Build
              </PixelButton>
              <PixelButton active={selectedMode === "cut"} tone="#ff8a5c" onClick={() => setSelectedMode("cut")}>
                Cut
              </PixelButton>
              <PixelButton onClick={growTrees}>Grow trees</PixelButton>
              <span className="rs-ctl__sep" aria-hidden="true" />
              {LAYER_BUTTONS.map(([id, label, tone]) => (
                <PixelButton key={id} tone={tone} active={layer === id} onClick={() => setLayer(layer === id ? null : id)}>
                  {label}
                </PixelButton>
              ))}
              <PixelButton active={showParams} onClick={() => setShowParams((v) => !v)}>
                Params
              </PixelButton>
              {coarse && (
                <span className="rs-pad" aria-label="Move">
                  <PixelButton onClick={() => move(0, -1)} aria-label="Move up"><PxIcon name="caret-u" /></PixelButton>
                  <PixelButton onClick={() => move(-1, 0)} aria-label="Move left"><PxIcon name="caret-l" /></PixelButton>
                  <PixelButton onClick={() => move(1, 0)} aria-label="Move right"><PxIcon name="caret-r" /></PixelButton>
                  <PixelButton onClick={() => move(0, 1)} aria-label="Move down"><PxIcon name="caret-d" /></PixelButton>
                </span>
              )}
            </div>
          </div>
        }
      >
        <SandboxScene model={model} coarse={coarse} reduced={reduced} />
      </Stage>
    </div>
  );
}
