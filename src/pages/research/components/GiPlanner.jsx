import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Stage, HudBar, PixelButton } from "./Stage";
import { CameraRig, FX_LAYER, isRealClick } from "../lib/pixel";
import { damp, hash2, useCoarsePointer, useReducedMotion } from "../lib/utils";

// ── model: unchanged from the original 2D planner ───────────────────────
const GRID_W = 21;
const GRID_H = 11;

const TILE_TYPES = {
  EMPTY: "empty",
  ROAD: "road",
  BUILDING: "building",
  VACANT: "vacant",
};

const INFRASTRUCTURE_TYPES = {
  FOREST: { id: "forest", label: "Forest", color: "#4ad34a", stats: { cooling: 10, runoff: 6, habitat: 9, radius: 3, cost: 30 } },
  WETLAND: { id: "wetland", label: "Wetland", color: "#60a5fa", stats: { cooling: 6, runoff: 10, habitat: 7, radius: 2, cost: 20 } },
  SHRUBLAND: { id: "shrubland", label: "Shrub", color: "#facc15", stats: { cooling: 4, runoff: 5, habitat: 5, radius: 1, cost: 10 } },
};

const typeOf = (id) => INFRASTRUCTURE_TYPES[id.toUpperCase()];

function buildGrid() {
  const map = Array(GRID_H)
    .fill(null)
    .map((_, y) =>
      Array(GRID_W)
        .fill(null)
        .map((__, x) => ({ x, y, type: TILE_TYPES.BUILDING, infrastructure: null }))
    );
  const setType = (x, y, t) => {
    if (x >= 0 && x < GRID_W && y >= 0 && y < GRID_H) map[y][x].type = t;
  };
  for (let x = 0; x < GRID_W; x++) {
    setType(x, 3, TILE_TYPES.ROAD);
    setType(x, 7, TILE_TYPES.ROAD);
  }
  for (let y = 0; y < GRID_H; y++) {
    setType(5, y, TILE_TYPES.ROAD);
    setType(13, y, TILE_TYPES.ROAD);
  }
  const vacantParcels = [
    { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 1, y: 2 }, { x: 3, y: 1 },
    { x: 7, y: 1 }, { x: 8, y: 1 }, { x: 9, y: 2 }, { x: 10, y: 1 },
    { x: 15, y: 1 }, { x: 16, y: 2 }, { x: 17, y: 1 },
    { x: 1, y: 5 }, { x: 2, y: 5 }, { x: 3, y: 5 },
    { x: 7, y: 5 }, { x: 8, y: 5 }, { x: 9, y: 5 }, { x: 10, y: 5 },
    { x: 15, y: 5 }, { x: 16, y: 5 },
    { x: 1, y: 9 }, { x: 2, y: 9 }, { x: 3, y: 9 },
    { x: 7, y: 9 }, { x: 8, y: 9 }, { x: 9, y: 9 },
    { x: 15, y: 9 }, { x: 16, y: 9 }, { x: 17, y: 9 },
  ];
  vacantParcels.forEach((p) => setType(p.x, p.y, TILE_TYPES.VACANT));
  return map;
}

// Cooling a single building receives; the metric below averages this.
function coolingAt(b, greenTiles) {
  let coolingReceived = 0;
  greenTiles.forEach((g) => {
    const dist = Math.sqrt((b.x - g.x) ** 2 + (b.y - g.y) ** 2);
    const stats = typeOf(g.infrastructure).stats;
    if (dist <= stats.radius + 1) coolingReceived += stats.cooling / (dist * 0.8 + 1);
  });
  return Math.min(coolingReceived, 20);
}

function useGiModel() {
  const [grid, setGrid] = useState([]);
  const [selectedTool, setSelectedTool] = useState("forest");
  const [metrics, setMetrics] = useState({ cooling: 0, runoff: 0, habitat: 0, cost: 0 });

  useEffect(() => {
    setGrid(buildGrid());
  }, []);

  useEffect(() => {
    if (grid.length === 0) return;
    let totalCoolingScore = 0;
    let totalRunoffScore = 0;
    let totalHabitatScore = 0;
    let totalCost = 0;
    const greenTiles = [];
    const buildings = [];
    let vacantCount = 0;
    grid.forEach((row) =>
      row.forEach((tile) => {
        if (tile.infrastructure) greenTiles.push(tile);
        if (tile.type === TILE_TYPES.BUILDING) buildings.push(tile);
        if (tile.type === TILE_TYPES.VACANT) vacantCount++;
      })
    );

    buildings.forEach((b) => {
      totalCoolingScore += coolingAt(b, greenTiles);
    });

    const inGrid = (n) => n.x >= 0 && n.x < GRID_W && n.y >= 0 && n.y < GRID_H;
    const neighbours = (g) => [
      { x: g.x + 1, y: g.y }, { x: g.x - 1, y: g.y }, { x: g.x, y: g.y + 1 }, { x: g.x, y: g.y - 1 },
    ];

    greenTiles.forEach((g) => {
      const stats = typeOf(g.infrastructure).stats;
      totalCost += stats.cost;
      let score = stats.runoff;
      let roadContacts = 0;
      neighbours(g).forEach((n) => {
        if (inGrid(n) && grid[n.y][n.x].type === TILE_TYPES.ROAD) roadContacts++;
      });
      score += roadContacts * 2;
      totalRunoffScore += score;
    });

    greenTiles.forEach((g) => {
      const stats = typeOf(g.infrastructure).stats;
      let connectivityBonus = 0;
      neighbours(g).forEach((n) => {
        if (inGrid(n) && grid[n.y][n.x].infrastructure) connectivityBonus += 2;
      });
      totalHabitatScore += stats.habitat + connectivityBonus;
    });

    const maxCost = vacantCount * 30 || 1;
    const maxRunoff = vacantCount * 15 || 1;
    const maxHabitat = vacantCount * 15 || 1;

    setMetrics({
      cooling: Math.min(100, (totalCoolingScore / (buildings.length || 1)) * 10),
      runoff: Math.min(100, (totalRunoffScore / maxRunoff) * 100),
      habitat: Math.min(100, (totalHabitatScore / maxHabitat) * 100),
      cost: Math.min(100, (totalCost / maxCost) * 100),
    });
  }, [grid]);

  const handleTileClick = (x, y) => {
    const newGrid = [...grid.map((row) => [...row])];
    const tile = newGrid[y][x];
    if (tile.type !== TILE_TYPES.VACANT) return;
    newGrid[y][x] = {
      ...tile,
      infrastructure: tile.infrastructure === selectedTool ? null : selectedTool,
    };
    setGrid(newGrid);
  };

  const clearAll = () =>
    setGrid((g) => g.map((row) => row.map((t) => (t.infrastructure ? { ...t, infrastructure: null } : t))));

  return { grid, selectedTool, setSelectedTool, metrics, handleTileClick, clearAll };
}

const getMetricColor = (val, isCost = false) => {
  if (isCost) {
    if (val > 75) return "#ff5f57";
    if (val > 40) return "#ffd700";
    return "#4ad34a";
  }
  if (val > 75) return "#4ad34a";
  if (val > 40) return "#ffd700";
  return "#ff5f57";
};

// ── view ────────────────────────────────────────────────────────────────
const wx = (gx) => gx - (GRID_W - 1) / 2;
const wz = (gy) => gy - (GRID_H - 1) / 2;

const HOT = new THREE.Color("#ff6a3d");
const MILD = new THREE.Color("#8d927f");
const COOL = new THREE.Color("#5fd3ff");
function roofColor(target, cooling) {
  const t = cooling / 20;
  if (t < 0.3) return target.copy(HOT).lerp(MILD, t / 0.3);
  return target.copy(MILD).lerp(COOL, (t - 0.3) / 0.7);
}

const FOREST_TREES = [[-0.22, -0.2], [0.22, -0.12], [-0.05, 0.22]];
const SHRUBS = [[-0.22, -0.2], [0.2, -0.22], [-0.18, 0.2], [0.22, 0.18]];
const REEDS = [[-0.3, -0.28], [0.28, -0.3], [0.3, 0.25], [-0.26, 0.3], [0.02, 0.04]];

function Infra({ tile }) {
  const group = useRef();
  const scale = useRef(0.01);
  const water = useRef();
  useFrame((state, dt) => {
    scale.current = damp(scale.current, 1, 7, dt);
    const s = scale.current;
    if (group.current) group.current.scale.set(s, s, s);
    if (water.current) {
      const k = 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 2.2 + tile.x);
      water.current.color.setRGB(0.28 + 0.1 * k, 0.6 + 0.08 * k, 0.95);
    }
  });
  const x = wx(tile.x);
  const z = wz(tile.y);
  return (
    <group ref={group} position={[x, 0.04, z]}>
      {tile.infrastructure === "forest" &&
        FOREST_TREES.map(([dx, dz], i) => (
          <group key={i} position={[dx, 0, dz]}>
            <mesh position={[0, 0.11, 0]}>
              <boxGeometry args={[0.08, 0.22, 0.08]} />
              <meshLambertMaterial color="#6b4a2b" />
            </mesh>
            <mesh position={[0, 0.36, 0]}>
              <boxGeometry args={[0.34, 0.3, 0.34]} />
              <meshLambertMaterial color="#3fae45" />
            </mesh>
            <mesh position={[0, 0.58, 0]}>
              <boxGeometry args={[0.2, 0.16, 0.2]} />
              <meshLambertMaterial color="#7dff9a" />
            </mesh>
          </group>
        ))}
      {tile.infrastructure === "wetland" && (
        <>
          <mesh position={[0, 0.0, 0]}>
            <boxGeometry args={[0.88, 0.05, 0.88]} />
            <meshLambertMaterial ref={water} color="#60a5fa" />
          </mesh>
          {REEDS.map(([dx, dz], i) => (
            <mesh key={i} position={[dx, 0.14, dz]}>
              <boxGeometry args={[0.05, 0.26, 0.05]} />
              <meshLambertMaterial color="#2f8f7a" />
            </mesh>
          ))}
        </>
      )}
      {tile.infrastructure === "shrubland" &&
        SHRUBS.map(([dx, dz], i) => (
          <mesh key={i} position={[dx, 0.09, dz]}>
            <boxGeometry args={[0.26, 0.18, 0.26]} />
            <meshLambertMaterial color="#facc15" />
          </mesh>
        ))}
    </group>
  );
}

function Ripple({ ripple, onDone }) {
  const mesh = useRef();
  const mat = useRef();
  useFrame((state) => {
    const age = state.clock.elapsedTime - ripple.t0;
    const life = 1.1;
    if (age > life) {
      onDone(ripple.id);
      return;
    }
    const k = age / life;
    const r = 0.4 + (ripple.radius - 0.4) * (1 - (1 - k) * (1 - k));
    if (mesh.current) mesh.current.scale.set(r, r, r);
    if (mat.current) mat.current.opacity = 0.9 * (1 - k);
  });
  return (
    <mesh ref={mesh} position={[ripple.x, 0.12, ripple.z]} rotation={[-Math.PI / 2, 0, 0]} layers={FX_LAYER}>
      <ringGeometry args={[0.92, 1, 40]} />
      <meshBasicMaterial ref={mat} color={ripple.color} transparent depthWrite={false} />
    </mesh>
  );
}

function RangePreview({ tile, tool }) {
  const ref = useRef();
  useFrame((state) => {
    if (ref.current) ref.current.rotation.z = state.clock.elapsedTime * 0.6;
  });
  if (!tile) return null;
  const t = typeOf(tool);
  const r = t.stats.radius + 1; // the cooling reach used by the metric
  return (
    <group position={[wx(tile.x), 1.4, wz(tile.y)]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh ref={ref} layers={FX_LAYER}>
        <ringGeometry args={[r - 0.06, r, 48, 1, 0, Math.PI * 1.7]} />
        <meshBasicMaterial color={t.color} transparent opacity={0.8} depthWrite={false} />
      </mesh>
    </group>
  );
}

function GiScene({ model }) {
  const { grid, selectedTool, handleTileClick } = model;
  const [hover, setHover] = useState(null);
  const [ripples, setRipples] = useState([]);
  const roofs = useRef();
  const pulse = useRef([]);
  const color = useMemo(() => new THREE.Color(), []);

  const tiles = useMemo(() => grid.flat(), [grid]);
  const buildings = useMemo(() => tiles.filter((t) => t.type === TILE_TYPES.BUILDING), [tiles]);
  const roads = useMemo(() => tiles.filter((t) => t.type === TILE_TYPES.ROAD), [tiles]);
  const vacant = useMemo(() => tiles.filter((t) => t.type === TILE_TYPES.VACANT), [tiles]);
  const green = useMemo(() => tiles.filter((t) => t.infrastructure), [tiles]);

  const heights = useMemo(
    // Kept low so the vacant lots between blocks stay visible from above.
    () => buildings.map((b) => 0.28 + hash2(b.x, b.y, 3) * 0.72 + (Math.abs(wx(b.x)) < 4 ? 0.22 : 0)),
    [buildings.length] // eslint-disable-line react-hooks/exhaustive-deps
  );

  // Static building bodies, road tiles and lane marks.
  const bodyRef = useRef();
  const roadRef = useRef();
  const laneRef = useRef();
  const lanes = useMemo(
    () =>
      roads.filter((r) => {
        const horiz = r.y === 3 || r.y === 7;
        const vert = r.x === 5 || r.x === 13;
        return horiz !== vert && (r.x + r.y) % 2 === 0;
      }),
    [roads]
  );

  useEffect(() => {
    const d = new THREE.Object3D();
    if (bodyRef.current) {
      buildings.forEach((b, i) => {
        const h = heights[i];
        d.position.set(wx(b.x), h / 2, wz(b.y));
        d.scale.set(1, h, 1);
        d.updateMatrix();
        bodyRef.current.setMatrixAt(i, d.matrix);
      });
      bodyRef.current.instanceMatrix.needsUpdate = true;
    }
    if (roadRef.current) {
      roads.forEach((r, i) => {
        d.position.set(wx(r.x), 0.03, wz(r.y));
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        roadRef.current.setMatrixAt(i, d.matrix);
      });
      roadRef.current.instanceMatrix.needsUpdate = true;
    }
    if (laneRef.current) {
      lanes.forEach((r, i) => {
        const horiz = r.y === 3 || r.y === 7;
        d.position.set(wx(r.x), 0.065, wz(r.y));
        d.rotation.set(0, horiz ? 0 : Math.PI / 2, 0);
        d.updateMatrix();
        laneRef.current.setMatrixAt(i, d.matrix);
      });
      laneRef.current.instanceMatrix.needsUpdate = true;
    }
  }, [buildings, roads, lanes, heights]);

  // Roof caps carry the per-building cooling, so the heat island visibly
  // breaks up around whatever gets planted.
  useEffect(() => {
    if (!roofs.current) return;
    const d = new THREE.Object3D();
    buildings.forEach((b, i) => {
      d.position.set(wx(b.x), heights[i] + 0.03, wz(b.y));
      d.updateMatrix();
      roofs.current.setMatrixAt(i, d.matrix);
      roofs.current.setColorAt(i, roofColor(color, coolingAt(b, green)));
    });
    roofs.current.instanceMatrix.needsUpdate = true;
    if (roofs.current.instanceColor) roofs.current.instanceColor.needsUpdate = true;
  }, [buildings, green, heights, color]);

  // Ripple out to the cooling reach whenever something is planted.
  const prevGreen = useRef(new Set());
  const clock = useRef(0);
  useFrame((state) => {
    clock.current = state.clock.elapsedTime;
    const t = state.clock.elapsedTime;
    pulse.current.forEach((m, i) => {
      if (!m) return;
      const k = 0.5 + 0.5 * Math.sin(t * 2.4 + i * 0.7);
      m.color.setRGB(0.1 + 0.08 * k, 0.34 + 0.22 * k, 0.17 + 0.1 * k);
    });
  });
  useEffect(() => {
    const now = new Set(green.map((g) => `${g.x},${g.y}:${g.infrastructure}`));
    const added = green.filter((g) => !prevGreen.current.has(`${g.x},${g.y}:${g.infrastructure}`));
    prevGreen.current = now;
    if (added.length === 0 || added.length > 3) return;
    setRipples((rs) => [
      ...rs,
      ...added.map((g) => {
        const t = typeOf(g.infrastructure);
        return {
          id: `${g.x}-${g.y}-${Math.random()}`,
          x: wx(g.x),
          z: wz(g.y),
          radius: t.stats.radius + 1,
          color: t.color,
          t0: clock.current,
        };
      }),
    ]);
  }, [green]);

  // One merged outline for every vacant lot, so the candidates read at a
  // glance against the dark blocks.
  const rims = useMemo(() => {
    const pts = [];
    const h = 0.105;
    const r = 0.46;
    vacant.forEach((t) => {
      const x = wx(t.x);
      const z = wz(t.y);
      pts.push(
        x - r, h, z - r, x + r, h, z - r,
        x + r, h, z - r, x + r, h, z + r,
        x + r, h, z + r, x - r, h, z + r,
        x - r, h, z + r, x - r, h, z - r
      );
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, [vacant.length]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => rims.dispose(), [rims]);

  const hoverTile = hover ? grid[hover.y]?.[hover.x] : null;

  return (
    <>
      <ambientLight intensity={0.55} />
      <directionalLight position={[6, 12, 8]} intensity={1.3} />
      <directionalLight position={[-8, 5, -4]} intensity={0.3} color="#b8c7ff" />

      <mesh position={[0, -0.16, 0]}>
        <boxGeometry args={[GRID_W + 0.5, 0.3, GRID_H + 0.5]} />
        <meshLambertMaterial color="#0d1511" />
      </mesh>

      <instancedMesh ref={roadRef} args={[null, null, roads.length]}>
        <boxGeometry args={[1, 0.06, 1]} />
        <meshLambertMaterial color="#1b2620" />
      </instancedMesh>
      <instancedMesh ref={laneRef} args={[null, null, Math.max(1, lanes.length)]} layers={FX_LAYER}>
        <boxGeometry args={[0.42, 0.02, 0.07]} />
        <meshBasicMaterial color="#5d6d62" />
      </instancedMesh>

      <instancedMesh ref={bodyRef} args={[null, null, buildings.length]}>
        <boxGeometry args={[0.8, 1, 0.8]} />
        <meshLambertMaterial color="#2c3831" />
      </instancedMesh>
      <instancedMesh ref={roofs} args={[null, null, buildings.length]}>
        <boxGeometry args={[0.8, 0.06, 0.8]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>

      {vacant.map((t, i) => {
        const isHover = hover && hover.x === t.x && hover.y === t.y;
        return (
          <mesh
            key={`${t.x}-${t.y}`}
            position={[wx(t.x), 0.05, wz(t.y)]}
            onClick={(e) => {
              e.stopPropagation();
              if (isRealClick(e)) handleTileClick(t.x, t.y);
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHover({ x: t.x, y: t.y });
            }}
            onPointerOut={() => setHover(null)}
          >
            <boxGeometry args={[0.92, 0.1, 0.92]} />
            {isHover && !t.infrastructure ? (
              <meshLambertMaterial color={typeOf(selectedTool).color} transparent opacity={0.55} />
            ) : (
              <meshLambertMaterial
                ref={(m) => {
                  pulse.current[i] = t.infrastructure ? null : m;
                }}
                color={t.infrastructure ? "#1b2d21" : "#1f5a32"}
              />
            )}
          </mesh>
        );
      })}

      <lineSegments geometry={rims} layers={FX_LAYER}>
        <lineBasicMaterial color="#7dff9a" />
      </lineSegments>

      {green.map((t) => (
        <Infra key={`${t.x}-${t.y}-${t.infrastructure}`} tile={t} />
      ))}

      {hoverTile && !hoverTile.infrastructure && <RangePreview tile={hoverTile} tool={selectedTool} />}

      {ripples.map((r) => (
        <Ripple key={r.id} ripple={r} onDone={(id) => setRipples((rs) => rs.filter((x) => x.id !== id))} />
      ))}
    </>
  );
}

export function GiPlanner() {
  const model = useGiModel();
  const reduced = useReducedMotion();
  const coarse = useCoarsePointer();
  const { metrics, selectedTool, setSelectedTool, clearAll, grid } = model;
  const planted = grid.flat().filter((t) => t.infrastructure).length;

  return (
    <Stage
      title="How to plan GI towards multifunctionality?"
      status="SIM"
      height="var(--slide-stage-h, 420px)"
      hud={
        <>
          <div className="rs-hud__tl">
            <div className="rs-hud__name">GI OPTIMIZATION</div>
            <div className="rs-hud__sub">
              {GRID_W}×{GRID_H} BLOCKS · {planted} PLANTED
            </div>
          </div>
          <div className="rs-hud__tr">
            <HudBar label="COOLING" value={metrics.cooling} tone={getMetricColor(metrics.cooling)} />
            <HudBar label="RUNOFF" value={metrics.runoff} tone={getMetricColor(metrics.runoff)} />
            <HudBar label="HABITAT" value={metrics.habitat} tone={getMetricColor(metrics.habitat)} />
            <HudBar label="COST" value={metrics.cost} tone={getMetricColor(metrics.cost, true)} />
          </div>
          <div className="rs-hud__bl">
            <span className="rs-legend">
              <span>
                ROOF HEAT
                <i style={{ background: "#ff6a3d" }} />
                <i style={{ background: "#8d927f" }} />
                <i style={{ background: "#5fd3ff" }} /> COOL
              </span>
            </span>
          </div>
        </>
      }
      controls={
        <div className="rs-ctl">
          <div className="rs-ctl__row">
            {Object.values(INFRASTRUCTURE_TYPES).map((type) => (
              <PixelButton
                key={type.id}
                tone={type.color}
                active={selectedTool === type.id}
                onClick={() => setSelectedTool(type.id)}
              >
                {type.label}
              </PixelButton>
            ))}
            <PixelButton onClick={clearAll} className="rs-pbtn--ghost">
              Clear
            </PixelButton>
            <span className="rs-ctl__aside">
              <span className="rs-blink">&gt;</span> CLICK VACANT LOTS{!coarse && " · DRAG TO TILT"}
            </span>
          </div>
        </div>
      }
    >
      <CameraRig
        target={[0, 0.3, 0]}
        distance={30}
        azimuth={0.5}
        elevation={0.94}
        bounds={[-10.6, 0, -5.6, 10.6, 1.3, 5.6]}
        padding={1.04}
        reduced={reduced}
        drag={!coarse}
      />
      {grid.length > 0 && <GiScene model={model} />}
    </Stage>
  );
}
