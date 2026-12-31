import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { Stage, HudStat, PixelButton, PixelSlider } from "./Stage";
import { CameraRig, FX_LAYER, isRealClick } from "../lib/pixel";
import { damp, hash2, useCoarsePointer, useReducedMotion } from "../lib/utils";

// ── model: unchanged from the original 2D planner ───────────────────────
const CANVAS_WIDTH = 400;
const CANVAS_HEIGHT = 250;
const ROWS = 4;
const COLS = 5;
const RAIN_GARDEN_UNIT_COST = 250;
const BASE_RUNOFF_COEFF = 0.9;
const GARDEN_RUNOFF_COEFF = 0.15;
const RAINFALL_INTENSITY = 2;

function buildCatchments() {
  const cellWidth = CANVAS_WIDTH / COLS;
  const cellHeight = CANVAS_HEIGHT / ROWS;
  const variance = 0.3;

  const vertices = [];
  for (let r = 0; r <= ROWS; r++) {
    const rowVertices = [];
    for (let c = 0; c <= COLS; c++) {
      let x = c * cellWidth;
      let y = r * cellHeight;
      if (r > 0 && r < ROWS && c > 0 && c < COLS) {
        x += (Math.random() - 0.5) * cellWidth * variance;
        y += (Math.random() - 0.5) * cellHeight * variance;
      }
      rowVertices.push({ x, y });
    }
    vertices.push(rowVertices);
  }

  const catchments = [];
  let idCounter = 0;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const p1 = vertices[r][c];
      const p2 = vertices[r][c + 1];
      const p3 = vertices[r + 1][c + 1];
      const p4 = vertices[r + 1][c];
      const area =
        0.5 *
        Math.abs(
          p1.x * p2.y + p2.x * p3.y + p3.x * p4.y + p4.x * p1.y -
            (p1.y * p2.x + p2.y * p3.x + p3.y * p4.x + p4.y * p1.x)
        );
      catchments.push({
        id: idCounter++,
        row: r,
        col: c,
        points: [p1, p2, p3, p4],
        center: {
          x: (p1.x + p2.x + p3.x + p4.x) / 4,
          y: (p1.y + p2.y + p3.y + p4.y) / 4,
        },
        area,
        percentGarden: Math.floor(Math.random() * 20),
        downstreamId: null,
      });
    }
  }

  catchments.forEach((cat) => {
    const { row, col, id } = cat;
    const neighbors = [];
    if (col < COLS - 1) neighbors.push(id + 1);
    if (row < ROWS - 1) neighbors.push(id + COLS);
    if (neighbors.length > 0) {
      const pick = (row + col) % 2 === 0 ? 0 : 1;
      cat.downstreamId = neighbors[pick] !== undefined ? neighbors[pick] : neighbors[0];
    }
  });
  return catchments;
}

const runoffVolume = (c) => {
  const gardenRatio = c.percentGarden / 100;
  const coeff = BASE_RUNOFF_COEFF * (1 - gardenRatio) + GARDEN_RUNOFF_COEFF * gardenRatio;
  return c.area * RAINFALL_INTENSITY * coeff;
};

function useGsiModel() {
  const [catchments, setCatchments] = useState([]);
  const [selectedId, setSelectedId] = useState(null);

  useEffect(() => {
    setCatchments(buildCatchments());
  }, []);

  const handleUpdatePercentage = (newPercent) => {
    if (selectedId === null) return;
    setCatchments((prev) =>
      prev.map((c) => (c.id === selectedId ? { ...c, percentGarden: parseInt(newPercent, 10) } : c))
    );
  };

  const stats = useMemo(() => {
    let totalCost = 0;
    let baselineRunoffTotal = 0;
    let currentRunoffTotal = 0;
    catchments.forEach((c) => {
      const gardenRatio = c.percentGarden / 100;
      totalCost += c.area * gardenRatio * RAIN_GARDEN_UNIT_COST;
      baselineRunoffTotal += c.area * RAINFALL_INTENSITY * BASE_RUNOFF_COEFF;
      currentRunoffTotal += runoffVolume(c);
    });
    const reduction = baselineRunoffTotal - currentRunoffTotal;
    const reductionPercent = baselineRunoffTotal > 0 ? (reduction / baselineRunoffTotal) * 100 : 0;
    return { totalCost, reductionPercent: reductionPercent.toFixed(1) };
  }, [catchments]);

  return { catchments, selectedId, setSelectedId, handleUpdatePercentage, stats };
}

// ── view ────────────────────────────────────────────────────────────────
const S = 0.025; // canvas px → world units
const toX = (px) => (px - CANVAS_WIDTH / 2) * S;
const toZ = (py) => (py - CANVAS_HEIGHT / 2) * S;
// Flow runs right and down in the original, so the terraces fall that way.
const elevation = (row, col) => 0.22 + (ROWS - 1 - row) * 0.17 + (COLS - 1 - col) * 0.12;

const SLOTS = 12;
const GRAY = new THREE.Color("#3b403d");
const GREEN = new THREE.Color("#4ad34a");
const WALL_GRAY = new THREE.Color("#1b201d");
const WALL_GREEN = new THREE.Color("#1f5a22");

function slotPositions(cat) {
  const [p1, p2, p3, p4] = cat.points;
  const out = [];
  const us = [0.2, 0.4, 0.6, 0.8];
  const vs = [0.27, 0.5, 0.73];
  vs.forEach((v) =>
    us.forEach((u) => {
      const top = { x: p1.x + (p2.x - p1.x) * u, y: p1.y + (p2.y - p1.y) * u };
      const bot = { x: p4.x + (p3.x - p4.x) * u, y: p4.y + (p3.y - p4.y) * u };
      out.push({ x: toX(top.x + (bot.x - top.x) * v), z: toZ(top.y + (bot.y - top.y) * v) });
    })
  );
  // Scatter the fill order so gardens don't grow in rows.
  return out
    .map((p, i) => ({ ...p, k: hash2(cat.id, i, 7) }))
    .sort((a, b) => a.k - b.k);
}

function Catchment({ cat, selected, hovered, onSelect, onHover, liftRef }) {
  const group = useRef();
  const geometry = useMemo(() => {
    const shape = new THREE.Shape(cat.points.map((p) => new THREE.Vector2(toX(p.x), -toZ(p.y))));
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: elevation(cat.row, cat.col),
      bevelEnabled: false,
    });
    g.rotateX(-Math.PI / 2);
    return g;
  }, [cat.points, cat.row, cat.col]);
  const edges = useMemo(() => new THREE.EdgesGeometry(geometry, 30), [geometry]);
  const mats = useMemo(
    () => [new THREE.MeshLambertMaterial(), new THREE.MeshLambertMaterial()],
    []
  );
  useEffect(() => () => {
    geometry.dispose();
    edges.dispose();
    mats.forEach((m) => m.dispose());
  }, [geometry, edges, mats]);

  const t = cat.percentGarden / 100;
  mats[0].color.copy(GRAY).lerp(GREEN, t);
  mats[1].color.copy(WALL_GRAY).lerp(WALL_GREEN, t);

  useFrame((_, dt) => {
    const target = selected ? 0.14 : hovered ? 0.05 : 0;
    const lift = damp(liftRef.current[cat.id] || 0, target, 10, dt);
    liftRef.current[cat.id] = lift;
    if (group.current) group.current.position.y = lift;
  });

  return (
    <group ref={group}>
      <mesh
        geometry={geometry}
        material={mats}
        onClick={(e) => {
          e.stopPropagation();
          if (isRealClick(e)) onSelect(cat.id);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover(cat.id);
        }}
        onPointerOut={() => onHover(null)}
      />
      {(selected || hovered) && (
        <lineSegments geometry={edges} layers={FX_LAYER}>
          <lineBasicMaterial color={selected ? "#ffffff" : "#7dff9a"} />
        </lineSegments>
      )}
      <Html
        position={[toX(cat.center.x), elevation(cat.row, cat.col) + 0.02, toZ(cat.center.y)]}
        center
        zIndexRange={[5, 0]}
        style={{ pointerEvents: "none" }}
      >
        <span className={`rs-tag${selected ? " is-on" : ""}`}>{cat.percentGarden}%</span>
      </Html>
    </group>
  );
}

const MAX_PARTICLES = 8;

function GsiScene({ model, reduced }) {
  const { catchments, selectedId, setSelectedId } = model;
  const [hoverId, setHoverId] = useState(null);
  const liftRef = useRef({});
  const gardens = useRef();
  const houses = useRef();
  const drops = useRef();
  const flow = useRef();
  const scales = useRef(new Float32Array(20 * SLOTS));
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const slots = useMemo(() => catchments.map(slotPositions), [catchments.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Link geometry is fixed once the layout exists; only the particle
  // counts follow the sliders, and those are read per frame.
  const links = useMemo(() => {
    const byId = new Map(catchments.map((c) => [c.id, c]));
    return catchments.map((c) => {
      const from = new THREE.Vector3(toX(c.center.x), elevation(c.row, c.col) + 0.06, toZ(c.center.y));
      const d = c.downstreamId !== null ? byId.get(c.downstreamId) : null;
      const to = d
        ? new THREE.Vector3(toX(d.center.x), elevation(d.row, d.col) + 0.06, toZ(d.center.y))
        : new THREE.Vector3(from.x + 1.0, 0.02, from.z + 0.35); // outlet off the edge
      return { id: c.id, from, to, outlet: !d, phase: hash2(c.id, 3, 11) };
    });
  }, [catchments.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const catchmentsRef = useRef(catchments);
  catchmentsRef.current = catchments;
  const volMax = useMemo(
    () => Math.max(1, ...catchments.map((c) => c.area * RAINFALL_INTENSITY * BASE_RUNOFF_COEFF)),
    [catchments.length] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const rain = useMemo(
    () =>
      Array.from({ length: 140 }, (_, i) => ({
        x: (hash2(i, 1, 5) - 0.5) * 10,
        z: (hash2(i, 2, 5) - 0.5) * 6.25,
        y: hash2(i, 3, 5) * 3.5,
        v: 2.2 + hash2(i, 4, 5) * 1.2,
      })),
    []
  );

  const dashLines = useMemo(
    () =>
      links
        .filter((l) => !l.outlet)
        .map((l) => {
          const g = new THREE.BufferGeometry().setFromPoints([l.from, l.to]);
          const line = new THREE.Line(
            g,
            new THREE.LineDashedMaterial({ color: "#60a5fa", dashSize: 0.08, gapSize: 0.08, transparent: true, opacity: 0.55 })
          );
          line.computeLineDistances();
          line.layers.set(FX_LAYER);
          return line;
        }),
    [links]
  );
  useEffect(() => () => dashLines.forEach((l) => { l.geometry.dispose(); l.material.dispose(); }), [dashLines]);

  useFrame((state, dt) => {
    const time = state.clock.elapsedTime;
    const lifts = liftRef.current;

    // Rain gardens and rooftops fill the same twelve slots per catchment:
    // every garden the slider adds takes over a roof.
    if (gardens.current && houses.current) {
      let g = 0;
      let h = 0;
      catchments.forEach((cat, ci) => {
        const n = Math.round((cat.percentGarden / 100) * SLOTS);
        const top = elevation(cat.row, cat.col) + (lifts[cat.id] || 0);
        (slots[ci] || []).forEach((p, si) => {
          const idx = ci * SLOTS + si;
          const want = si < n ? 1 : 0;
          scales.current[idx] = damp(scales.current[idx], want, 9, dt);
          const s = scales.current[idx];
          if (s > 0.02) {
            dummy.position.set(p.x, top + 0.035 * s, p.z);
            dummy.scale.set(s, s, s);
            dummy.updateMatrix();
            gardens.current.setMatrixAt(g++, dummy.matrix);
          }
          const roof = 1 - s;
          if (p.k > 0.55 && roof > 0.02) {
            const hgt = 0.1 + p.k * 0.26;
            dummy.position.set(p.x, top + (hgt * roof) / 2, p.z);
            dummy.scale.set(roof, hgt * roof, roof);
            dummy.updateMatrix();
            houses.current.setMatrixAt(h++, dummy.matrix);
          }
        });
      });
      gardens.current.count = g;
      houses.current.count = h;
      gardens.current.instanceMatrix.needsUpdate = true;
      houses.current.instanceMatrix.needsUpdate = true;
    }

    // Runoff particles hop from each catchment to the one it drains into.
    // Their number tracks that catchment's own runoff volume, so adding
    // gardens visibly thins the stream.
    if (flow.current) {
      let k = 0;
      const speed = reduced ? 0.12 : 0.38;
      const cats = catchmentsRef.current;
      links.forEach((l) => {
        const lift = lifts[l.id] || 0;
        const n = cats[l.id] ? Math.round((MAX_PARTICLES * runoffVolume(cats[l.id])) / volMax) : 0;
        for (let i = 0; i < n; i++) {
          const u = (time * speed + l.phase + i / Math.max(1, n)) % 1;
          const x = l.from.x + (l.to.x - l.from.x) * u;
          const z = l.from.z + (l.to.z - l.from.z) * u;
          const y = l.from.y + lift + (l.to.y - l.from.y - lift) * u + Math.sin(u * Math.PI) * 0.22;
          dummy.position.set(x, y, z);
          dummy.scale.setScalar(1);
          dummy.updateMatrix();
          flow.current.setMatrixAt(k++, dummy.matrix);
        }
      });
      flow.current.count = k;
      flow.current.instanceMatrix.needsUpdate = true;
    }

    if (drops.current) {
      rain.forEach((d, i) => {
        if (!reduced) d.y -= d.v * dt;
        if (d.y < 0.1) d.y += 3.4;
        dummy.position.set(d.x, d.y, d.z);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        drops.current.setMatrixAt(i, dummy.matrix);
      });
      drops.current.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <>
      <ambientLight intensity={0.5} />
      <directionalLight position={[4, 9, 6]} intensity={1.35} />
      <directionalLight position={[-6, 4, -3]} intensity={0.3} color="#b8c7ff" />

      {/* base slab */}
      <mesh position={[0, -0.08, 0]}>
        <boxGeometry args={[10.3, 0.16, 6.55]} />
        <meshLambertMaterial color="#0e1511" />
      </mesh>

      {catchments.map((cat) => (
        <Catchment
          key={cat.id}
          cat={cat}
          selected={selectedId === cat.id}
          hovered={hoverId === cat.id}
          onSelect={setSelectedId}
          onHover={setHoverId}
          liftRef={liftRef}
        />
      ))}

      <instancedMesh ref={gardens} args={[null, null, 20 * SLOTS]} frustumCulled={false}>
        <boxGeometry args={[0.2, 0.07, 0.2]} />
        <meshLambertMaterial color="#7dff9a" />
      </instancedMesh>
      <instancedMesh ref={houses} args={[null, null, 20 * SLOTS]} frustumCulled={false}>
        <boxGeometry args={[0.16, 1, 0.16]} />
        <meshLambertMaterial color="#9aa59d" />
      </instancedMesh>
      <instancedMesh ref={flow} args={[null, null, 20 * MAX_PARTICLES]} frustumCulled={false} layers={FX_LAYER}>
        <boxGeometry args={[0.07, 0.07, 0.07]} />
        <meshBasicMaterial color="#60a5fa" />
      </instancedMesh>
      <instancedMesh ref={drops} args={[null, null, rain.length]} frustumCulled={false} layers={FX_LAYER}>
        <boxGeometry args={[0.014, 0.16, 0.014]} />
        <meshBasicMaterial color="#9fd3ff" transparent opacity={0.55} />
      </instancedMesh>
      {dashLines.map((line, i) => (
        <primitive key={i} object={line} />
      ))}
    </>
  );
}

export function GsiPlanner() {
  const model = useGsiModel();
  const reduced = useReducedMotion();
  const coarse = useCoarsePointer();
  const { catchments, selectedId, setSelectedId, handleUpdatePercentage, stats } = model;
  const selected = catchments.find((c) => c.id === selectedId);

  return (
    <Stage
      title="How to place GSI to reduce flooding and cost in cities?"
      status="SIM"
      height="var(--slide-stage-h, 420px)"
      hud={
        <>
          <div className="rs-hud__tl">
            <div className="rs-hud__name">GSI PLANNER</div>
            <div className="rs-hud__sub">{catchments.length} SUB-CATCHMENTS · RAIN {RAINFALL_INTENSITY}x</div>
          </div>
          <div className="rs-hud__tr">
            <HudStat label="RUNOFF REDUCTION" value={`${stats.reductionPercent}%`} tone="#60a5fa" />
            <HudStat label="EST. COST" value={`$${(stats.totalCost / 1000).toFixed(1)}k`} tone="#ffd23f" />
          </div>
          <div className="rs-hud__bl">
            <span className="rs-legend">
              <span><i style={{ background: "#3b403d" }} /> IMPERVIOUS</span>
              <span><i style={{ background: "#4ad34a" }} /> RAIN GARDEN</span>
              <span><i style={{ background: "#60a5fa" }} /> RUNOFF</span>
            </span>
          </div>
        </>
      }
      controls={
        selected ? (
          <div className="rs-ctl">
            <div className="rs-ctl__head">
              <span>SUB-CATCHMENT #{selected.id}</span>
              <PixelButton onClick={() => setSelectedId(null)}>[CLOSE]</PixelButton>
            </div>
            <PixelSlider
              label="RAIN GARDEN %"
              value={selected.percentGarden}
              onChange={handleUpdatePercentage}
              tone="#4ad34a"
            />
          </div>
        ) : (
          <div className="rs-ctl rs-ctl--hint">
            <span className="rs-blink">&gt;</span> CLICK A SUB-CATCHMENT TO EDIT ITS RAIN GARDEN SHARE
            {!coarse && <span className="rs-ctl__aside">DRAG TO TILT</span>}
          </div>
        )
      }
    >
      <CameraRig
        target={[0, 0.45, 0]}
        distance={24}
        azimuth={0.52}
        elevation={0.74}
        bounds={[-5.1, 0, -3.2, 5.1, 1.35, 3.2]}
        padding={1.06}
        reduced={reduced}
        drag={!coarse}
      />
      {catchments.length > 0 && <GsiScene model={model} reduced={reduced} />}
    </Stage>
  );
}
