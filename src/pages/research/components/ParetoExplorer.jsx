import React, { useEffect, useMemo, useRef, useState } from "react";
import { PxIcon } from "../../../components/PxIcon";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { Stage, HudStat, PixelSlider } from "./Stage";
import { CameraRig, FX_LAYER, isRealClick } from "../lib/pixel";
import { damp, useCoarsePointer, useReducedMotion } from "../lib/utils";
import { dominates, fastNonDominatedSort } from "../lib/nsga2";

// ── model ───────────────────────────────────────────────────────────────
// The old demo scattered 40 noisy points, so some "front" points were
// dominated by others. Here the front is built strictly non-dominated
// (risk falls as cost rises), every other plan is a front plan made worse
// on both objectives, and the ranks shown come from an actual
// non-dominated sort rather than from how the data was built.
function makePlans(rnd = Math.random) {
  const nFront = 22;
  const costs = [];
  for (let i = 0; i < nFront; i++) costs.push(4 + (92 * (i + 0.15 + rnd() * 0.7)) / nFront);
  costs.sort((a, b) => a - b);
  const front = costs.map((c) => ({ cost: c, risk: 7 + 1900 / (c + 20) + (rnd() - 0.5) * 3 }));
  for (let i = 1; i < front.length; i++) {
    if (front[i].risk >= front[i - 1].risk - 0.4) front[i].risk = front[i - 1].risk - 0.4 - rnd() * 0.6;
  }
  const dominated = [];
  for (let i = 0; i < 40; i++) {
    const f = front[Math.floor(rnd() * front.length)];
    dominated.push({
      cost: Math.min(99, f.cost + 1 + rnd() * 22),
      risk: Math.min(97, f.risk + 2 + rnd() * 26),
    });
  }
  const plans = [...front, ...dominated].map((p, i) => ({ id: i + 1, ...p, rank: 0, dominator: null }));
  const objs = plans.map((p) => [p.cost, p.risk]);
  const { rank } = fastNonDominatedSort(objs);
  plans.forEach((p, i) => { p.rank = rank[i]; });
  plans.forEach((p, i) => {
    if (p.rank === 1) return;
    let best = null;
    let bestD = Infinity;
    plans.forEach((q, j) => {
      if (q.rank !== 1 || !dominates(objs[j], objs[i])) return;
      const d = Math.hypot(q.cost - p.cost, q.risk - p.risk);
      if (d < bestD) {
        bestD = d;
        best = q.id;
      }
    });
    p.dominator = best;
  });
  return plans;
}

function useParetoModel() {
  const [budget, setBudget] = useState(50);
  const points = useMemo(() => makePlans(), []);
  const feasiblePoints = points.filter((p) => p.cost <= budget);
  // Lowest risk within budget; ties go to the cheaper plan. By dominance
  // this is always a front plan.
  const bestPoint = feasiblePoints.reduce(
    (min, p) => (p.risk < min.risk || (p.risk === min.risk && p.cost < min.cost) ? p : min),
    { risk: Infinity, cost: Infinity }
  );
  return { budget, setBudget, points, feasiblePoints, bestPoint };
}

// ── view ────────────────────────────────────────────────────────────────
const X = (cost) => cost / 10;
const Y = (risk) => (risk / 100) * 6;
const TOP = 6.3;
const RIGHT = 10.3;

const C = {
  front: new THREE.Color("#7dff9a"),
  frontOut: new THREE.Color("#2d5a3d"),
  dom: new THREE.Color("#8fa497"),
  domOut: new THREE.Color("#2a3a30"),
  best: new THREE.Color("#ffd23f"),
  hover: new THREE.Color("#ffffff"),
};

function Chart() {
  const grid = useMemo(() => {
    const pts = [];
    for (let c = 10; c <= 100; c += 10) pts.push(X(c), 0, -0.34, X(c), TOP, -0.34);
    for (let r = 20; r <= 100; r += 20) pts.push(0, Y(r), -0.34, RIGHT, Y(r), -0.34);
    for (let z = 0.4; z <= 2.4; z += 0.5) pts.push(0, 0, z, RIGHT, 0, z);
    for (let c = 0; c <= 100; c += 10) pts.push(X(c), 0, -0.4, X(c), 0, 2.4);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, []);
  useEffect(() => () => grid.dispose(), [grid]);
  return (
    <group>
      <mesh position={[RIGHT / 2, TOP / 2, -0.45]}>
        <boxGeometry args={[RIGHT + 0.3, TOP + 0.3, 0.12]} />
        <meshLambertMaterial color="#0c1a12" />
      </mesh>
      <lineSegments geometry={grid} layers={FX_LAYER}>
        <lineBasicMaterial color="#173024" />
      </lineSegments>
      <mesh position={[RIGHT / 2, -0.03, 0]}>
        <boxGeometry args={[RIGHT, 0.06, 0.06]} />
        <meshLambertMaterial color="#cfeed6" />
      </mesh>
      <mesh position={[-0.03, TOP / 2, 0]}>
        <boxGeometry args={[0.06, TOP, 0.06]} />
        <meshLambertMaterial color="#cfeed6" />
      </mesh>
      {[0, 20, 40, 60, 80, 100].map((c) => (
        <Html key={`x${c}`} position={[X(c), -0.34, 0]} center style={{ pointerEvents: "none" }}>
          <span className="rs-axis rs-axis--tick">${c}</span>
        </Html>
      ))}
      {[20, 40, 60, 80, 100].map((r) => (
        <Html key={`y${r}`} position={[-0.42, Y(r), 0]} center style={{ pointerEvents: "none" }}>
          <span className="rs-axis rs-axis--tick">{r}%</span>
        </Html>
      ))}
      <Html position={[RIGHT - 0.4, -0.72, 0]} center style={{ pointerEvents: "none" }}>
        <span className="rs-axis">COST <PxIcon name="arrow-r" /></span>
      </Html>
      <Html position={[-0.25, TOP + 0.34, 0]} center style={{ pointerEvents: "none" }}>
        <span className="rs-axis">FLOOD RISK <PxIcon name="arrow-u" /></span>
      </Html>
    </group>
  );
}

// Attainment staircase of the front, and the region it dominates.
function FrontShape({ points }) {
  const { line, fill } = useMemo(() => {
    const front = points.filter((p) => p.rank === 1).sort((a, b) => a.cost - b.cost);
    const stair = [];
    stair.push([X(front[0].cost), TOP]);
    front.forEach((p, i) => {
      stair.push([X(p.cost), Y(p.risk)]);
      const next = front[i + 1];
      stair.push([next ? X(next.cost) : RIGHT, Y(p.risk)]);
    });
    const pts = [];
    for (let i = 0; i < stair.length - 1; i++) {
      pts.push(stair[i][0], stair[i][1], -0.05, stair[i + 1][0], stair[i + 1][1], -0.05);
    }
    const l = new THREE.BufferGeometry();
    l.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const shape = new THREE.Shape();
    shape.moveTo(stair[0][0], stair[0][1]);
    stair.forEach(([x, y]) => shape.lineTo(x, y));
    shape.lineTo(RIGHT, TOP);
    shape.lineTo(stair[0][0], TOP);
    return { line: l, fill: new THREE.ShapeGeometry(shape) };
  }, [points]);
  useEffect(() => () => {
    line.dispose();
    fill.dispose();
  }, [line, fill]);
  return (
    <group>
      <mesh geometry={fill} position={[0, 0, -0.3]} layers={FX_LAYER}>
        <meshBasicMaterial color="#7dff9a" transparent opacity={0.045} depthWrite={false} />
      </mesh>
      <lineSegments geometry={line} layers={FX_LAYER}>
        <lineBasicMaterial color="#4fbf72" />
      </lineSegments>
    </group>
  );
}

function BudgetWall({ budget }) {
  const wall = useRef();
  const veil = useRef();
  const x = useRef(X(budget));
  useFrame((_, dt) => {
    x.current = damp(x.current, X(budget), 14, dt);
    if (wall.current) wall.current.position.x = x.current;
    if (veil.current) {
      const w = Math.max(0.001, RIGHT - x.current);
      veil.current.scale.x = w;
      veil.current.position.x = x.current + w / 2;
    }
  });
  return (
    <>
      <group ref={wall}>
        <mesh position={[0, TOP / 2, 0.6]} rotation={[0, Math.PI / 2, 0]} layers={FX_LAYER}>
          <planeGeometry args={[2.2, TOP + 0.2]} />
          <meshBasicMaterial color="#7dff9a" transparent opacity={0.08} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
        <mesh position={[0, TOP / 2, -0.05]} layers={FX_LAYER}>
          <boxGeometry args={[0.05, TOP + 0.2, 0.05]} />
          <meshBasicMaterial color="#7dff9a" />
        </mesh>
        <mesh position={[0, 0.01, 0.6]} layers={FX_LAYER}>
          <boxGeometry args={[0.06, 0.02, 2.2]} />
          <meshBasicMaterial color="#7dff9a" />
        </mesh>
      </group>
      <mesh ref={veil} position={[RIGHT / 2, TOP / 2, -0.28]} layers={FX_LAYER}>
        <boxGeometry args={[1, TOP, 0.02]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.38} depthWrite={false} />
      </mesh>
    </>
  );
}

function Plans({ model, hoverId, setHoverId }) {
  const { points, budget, bestPoint } = model;
  const mesh = useRef();
  const beacon = useRef();
  const scales = useRef(points.map(() => 1));
  const colors = useRef(points.map(() => new THREE.Color("#6b8172")));
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame((state, dt) => {
    if (!mesh.current) return;
    points.forEach((p, i) => {
      const feasible = p.cost <= budget;
      const isBest = p.id === bestPoint.id;
      const target = isBest
        ? C.best
        : p.id === hoverId
        ? C.hover
        : p.rank === 1
        ? feasible ? C.front : C.frontOut
        : feasible ? C.dom : C.domOut;
      colors.current[i].lerp(target, 1 - Math.exp(-12 * dt));
      const s = isBest ? 1.7 + 0.15 * Math.sin(state.clock.elapsedTime * 5) : p.rank === 1 ? 1.1 : 0.8;
      scales.current[i] = damp(scales.current[i], s, 10, dt);
      dummy.position.set(X(p.cost), Y(p.risk), p.rank === 1 ? 0 : -0.16);
      dummy.scale.setScalar(scales.current[i]);
      dummy.updateMatrix();
      mesh.current.setMatrixAt(i, dummy.matrix);
      mesh.current.setColorAt(i, colors.current[i]);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
    if (beacon.current) {
      beacon.current.visible = Number.isFinite(bestPoint.risk);
      if (beacon.current.visible) {
        const y0 = Y(bestPoint.risk) + 0.2;
        beacon.current.position.set(X(bestPoint.cost), (y0 + TOP + 0.2) / 2, 0);
        beacon.current.scale.y = Math.max(0.01, TOP + 0.2 - y0);
      }
    }
  });

  const hovered = points.find((p) => p.id === hoverId);
  const dominator = hovered && hovered.dominator ? points.find((p) => p.id === hovered.dominator) : null;
  const link = useMemo(() => {
    if (!hovered || !dominator) return null;
    const g = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(X(hovered.cost), Y(hovered.risk), -0.16),
      new THREE.Vector3(X(dominator.cost), Y(dominator.risk), 0),
    ]);
    return g;
  }, [hovered, dominator]);
  useEffect(() => () => link && link.dispose(), [link]);

  return (
    <>
      <instancedMesh
        ref={mesh}
        args={[null, null, points.length]}
        frustumCulled={false}
        onPointerMove={(e) => {
          e.stopPropagation();
          setHoverId(points[e.instanceId]?.id ?? null);
        }}
        onPointerOut={() => setHoverId(null)}
        onClick={(e) => {
          if (isRealClick(e)) setHoverId(points[e.instanceId]?.id ?? null);
        }}
      >
        <boxGeometry args={[0.2, 0.2, 0.2]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
      <mesh ref={beacon} layers={FX_LAYER}>
        <boxGeometry args={[0.07, 1, 0.07]} />
        <meshBasicMaterial color="#ffd23f" transparent opacity={0.55} depthWrite={false} />
      </mesh>
      {Number.isFinite(bestPoint.risk) && (
        <Html position={[X(bestPoint.cost), TOP + 0.45, 0]} center style={{ pointerEvents: "none" }}>
          <span className="rs-tag rs-tag--best">
            BEST · ${Math.round(bestPoint.cost)} · {bestPoint.risk.toFixed(1)}%
          </span>
        </Html>
      )}
      {link && (
        <lineSegments geometry={link} layers={FX_LAYER}>
          <lineBasicMaterial color="#ffffff" />
        </lineSegments>
      )}
      {hovered && (
        <Html position={[X(hovered.cost), Y(hovered.risk) + 0.42, 0]} center style={{ pointerEvents: "none" }}>
          <span className="rs-tag rs-tag--info">
            PLAN #{hovered.id} · ${Math.round(hovered.cost)} · {hovered.risk.toFixed(1)}%
            <br />
            {hovered.rank === 1
              ? "NON-DOMINATED"
              : `DOMINATED BY #${hovered.dominator}: CHEAPER & SAFER`}
          </span>
        </Html>
      )}
    </>
  );
}

export function ParetoExplorer() {
  const model = useParetoModel();
  const reduced = useReducedMotion();
  const coarse = useCoarsePointer();
  const [hoverId, setHoverId] = useState(null);
  const { budget, setBudget, points, feasiblePoints, bestPoint } = model;
  const frontCount = points.filter((p) => p.rank === 1).length;
  const feasibleFront = feasiblePoints.filter((p) => p.rank === 1).length;

  return (
    <Stage
      title="Interactive Decision Making"
      status="LIVE"
      height="var(--slide-stage-h, 420px)"
      hud={
        <>
          <div className="rs-hud__tl">
            <div className="rs-hud__name">DECISION DASHBOARD</div>
            <div className="rs-hud__sub">
              {points.length} EVALUATED PLANS · {frontCount} NON-DOMINATED
            </div>
          </div>
          <div className="rs-hud__tr">
            <HudStat label="BUDGET" value={`$${budget}`} tone="#7dff9a" />
            <HudStat
              label="BEST RISK"
              value={Number.isFinite(bestPoint.risk) ? `${bestPoint.risk.toFixed(1)}%` : "--"}
              tone="#ffd23f"
            />
          </div>
          <div className="rs-hud__bl">
            <span className="rs-legend">
              <span><i style={{ background: "#7dff9a" }} /> PARETO FRONT</span>
              <span><i style={{ background: "#8fa497" }} /> DOMINATED</span>
              <span><i style={{ background: "#ffd23f" }} /> BEST IN BUDGET</span>
            </span>
          </div>
        </>
      }
      controls={
        <div className="rs-ctl">
          <PixelSlider
            label="BUDGET CONSTRAINT"
            value={budget}
            onChange={setBudget}
            format={(v) => `$${v}`}
            tone="#7dff9a"
          />
          <div className="rs-ctl__note">
            {feasiblePoints.length > 0 ? (
              <>
                <strong>{feasiblePoints.length}</strong> solutions feasible ({feasibleFront} on the front). Best risk:{" "}
                <strong>{bestPoint.risk.toFixed(1)}%</strong> at ${Math.round(bestPoint.cost)}.
              </>
            ) : (
              "Budget too low. No feasible solutions."
            )}
            <span className="rs-ctl__aside">HOVER A PLAN{!coarse && " · DRAG TO TILT"}</span>
          </div>
        </div>
      }
    >
      <CameraRig
        target={[RIGHT / 2, TOP / 2 + 0.55, 0.3]}
        distance={22}
        azimuth={0.36}
        elevation={0.3}
        bounds={[-0.9, -0.9, -0.5, RIGHT + 0.4, TOP + 1.6, 1.6]}
        padding={1.14}
        sway={0.05}
        reduced={reduced}
        drag={!coarse}
        dragLimit={0.7}
      />
      <ambientLight intensity={0.6} />
      <directionalLight position={[4, 9, 10]} intensity={1.25} />
      <directionalLight position={[-6, 3, -4]} intensity={0.3} color="#b8c7ff" />
      <Chart />
      <FrontShape points={points} />
      <BudgetWall budget={budget} />
      <Plans model={model} hoverId={hoverId} setHoverId={setHoverId} />
    </Stage>
  );
}
