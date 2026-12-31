import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Stage, HudStat } from "./Stage";
import { CameraRig, FX_LAYER, HIT_LAYER, isRealClick } from "../lib/pixel";
import { mulberry32, useCoarsePointer, useReducedMotion } from "../lib/utils";

// ── model: unchanged from the original 2D graph ─────────────────────────
const WIDTH = 400;
const HEIGHT = 250;

function makePatches() {
  const patches = [];
  for (let i = 0; i < 8; i++) {
    patches.push({
      x: Math.random() * 400,
      y: Math.random() * 250,
      radius: 30 + Math.random() * 50,
      intensity: 0.05 + Math.random() * 0.1,
    });
  }
  return patches;
}

function makeGraph() {
  const rows = 3;
  const cols = 4;
  const paddingX = 60;
  const paddingY = 50;
  const nodes = [];
  const edges = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      nodes.push({
        id: r * cols + c,
        x: paddingX + c * ((WIDTH - 2 * paddingX) / (cols - 1)),
        y: paddingY + r * ((HEIGHT - 2 * paddingY) / (rows - 1)),
      });
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const curr = r * cols + c;
      if (c < cols - 1) edges.push({ source: curr, target: curr + 1, active: Math.random() > 0.4 });
      if (r < rows - 1) edges.push({ source: curr, target: curr + cols, active: Math.random() > 0.4 });
    }
  }
  return { nodes, edges };
}

function reachableFromHub(nodes, edges) {
  const adj = new Map();
  nodes.forEach((n) => adj.set(n.id, []));
  edges.forEach((e) => {
    if (e.active) {
      adj.get(e.source).push(e.target);
      adj.get(e.target).push(e.source);
    }
  });
  const visited = new Set([0]);
  const queue = [0];
  while (queue.length > 0) {
    const curr = queue.shift();
    for (const n of adj.get(curr) || []) {
      if (!visited.has(n)) {
        visited.add(n);
        queue.push(n);
      }
    }
  }
  return visited;
}

// Impact an edge adds, sampled every 5px exactly as the original did.
function edgeImpact(e, nodes, patches) {
  const n1 = nodes[e.source];
  const n2 = nodes[e.target];
  const dist = Math.hypot(n2.x - n1.x, n2.y - n1.y);
  const steps = Math.max(1, Math.floor(dist / 5));
  let impact = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = n1.x + (n2.x - n1.x) * t;
    const py = n1.y + (n2.y - n1.y) * t;
    for (const patch of patches) {
      const d = Math.hypot(px - patch.x, py - patch.y);
      if (d < patch.radius) impact += patch.intensity * (1 - d / patch.radius) * 10;
    }
  }
  return impact;
}

function useRoadModel() {
  const habitatPatches = useMemo(makePatches, []);
  const [nodes, setNodes] = useState([]);
  const [edges, setEdges] = useState([]);
  const [isConnected, setIsConnected] = useState(false);
  const [habitatImpact, setHabitatImpact] = useState("LOW");

  useEffect(() => {
    const g = makeGraph();
    setNodes(g.nodes);
    setEdges(g.edges);
  }, []);

  useEffect(() => {
    if (nodes.length === 0) return;
    setIsConnected(reachableFromHub(nodes, edges).size === nodes.length);
    let totalImpact = 0;
    edges.forEach((e) => {
      if (e.active) totalImpact += edgeImpact(e, nodes, habitatPatches);
    });
    if (totalImpact < 10) setHabitatImpact("LOW");
    else if (totalImpact < 25) setHabitatImpact("MEDIUM");
    else setHabitatImpact("HIGH");
  }, [nodes, edges, habitatPatches]);

  const toggleEdge = (index) =>
    setEdges((prev) => prev.map((e, i) => (i === index ? { ...e, active: !e.active } : e)));

  return { habitatPatches, nodes, edges, isConnected, habitatImpact, toggleEdge };
}

// ── view ────────────────────────────────────────────────────────────────
const S = 0.025;
const toX = (px) => (px - WIDTH / 2) * S;
const toZ = (py) => (py - HEIGHT / 2) * S;

function habitatTexture(patches) {
  const c = document.createElement("canvas");
  c.width = 100;
  c.height = 62;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#0c1510";
  ctx.fillRect(0, 0, c.width, c.height);
  const k = c.width / WIDTH;
  patches.forEach((p) => {
    const g = ctx.createRadialGradient(p.x * k, p.y * k, 0, p.x * k, p.y * k, p.radius * k);
    g.addColorStop(0, `rgba(74, 211, 74, ${Math.min(0.85, p.intensity * 4.2)})`);
    g.addColorStop(1, "rgba(74, 211, 74, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x * k, p.y * k, p.radius * k, 0, Math.PI * 2);
    ctx.fill();
  });
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Trees scattered inside each habitat patch, denser toward its core.
function forestFor(patches) {
  const trees = [];
  patches.forEach((p, pi) => {
    const rnd = mulberry32(Math.floor(p.x * 131 + p.y * 17 + pi * 7919));
    const tries = Math.round(p.radius * p.intensity * 9);
    for (let i = 0; i < tries; i++) {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * p.radius;
      if (rnd() > 1 - r / p.radius + 0.25) continue;
      const x = p.x + Math.cos(a) * r;
      const y = p.y + Math.sin(a) * r;
      if (x < 4 || x > WIDTH - 4 || y < 4 || y > HEIGHT - 4) continue;
      trees.push({ x: toX(x), z: toZ(y), h: 0.18 + rnd() * 0.22, tone: rnd() });
    }
  });
  return trees;
}

const IMPACT_TONES = ["#dfe7e1", "#ffd23f", "#ff5f57"];
const impactTone = (v) => (v < 2 ? IMPACT_TONES[0] : v < 6 ? IMPACT_TONES[1] : IMPACT_TONES[2]);

function Segment({ edge, index, nodes, impact, hovered, onToggle, onHover }) {
  const a = nodes[edge.source];
  const b = nodes[edge.target];
  const ax = toX(a.x);
  const az = toZ(a.y);
  const bx = toX(b.x);
  const bz = toZ(b.y);
  const len = Math.hypot(bx - ax, bz - az);
  const angle = -Math.atan2(bz - az, bx - ax);
  const mid = [(ax + bx) / 2, 0, (az + bz) / 2];
  const dashes = useMemo(() => {
    const n = Math.floor(len / 0.32);
    return Array.from({ length: n }, (_, i) => -len / 2 + 0.16 + i * 0.32 + 0.08);
  }, [len]);

  return (
    <group position={mid} rotation={[0, angle, 0]}>
      {edge.active ? (
        <>
          <mesh position={[0, 0.05, 0]}>
            <boxGeometry args={[len, 0.07, 0.2]} />
            <meshLambertMaterial color={hovered ? "#ffffff" : impactTone(impact)} />
          </mesh>
          {dashes.map((x, i) => (
            <mesh key={i} position={[x, 0.09, 0]} layers={FX_LAYER}>
              <boxGeometry args={[0.12, 0.01, 0.03]} />
              <meshBasicMaterial color="#39453e" />
            </mesh>
          ))}
        </>
      ) : (
        dashes.map((x, i) =>
          i % 2 === 0 ? (
            <mesh key={i} position={[x, 0.025, 0]} layers={FX_LAYER}>
              <boxGeometry args={[0.2, 0.02, 0.2]} />
              <meshBasicMaterial color={hovered ? "#7dff9a" : "#2e4537"} />
            </mesh>
          ) : null
        )
      )}
      {/* generous, invisible click target */}
      <mesh
        layers={HIT_LAYER}
        position={[0, 0.1, 0]}
        onClick={(e) => {
          e.stopPropagation();
          if (isRealClick(e)) onToggle(index);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHover(index);
        }}
        onPointerOut={() => onHover(null)}
      >
        <boxGeometry args={[Math.max(0.2, len - 0.3), 0.3, 0.5]} />
        <meshBasicMaterial />
      </mesh>
    </group>
  );
}

function Traffic({ nodes, edges, reachable, reduced }) {
  const ref = useRef();
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);
  useFrame((state) => {
    if (!ref.current) return;
    const t = state.clock.elapsedTime * (reduced ? 0.08 : 0.28);
    let k = 0;
    edges.forEach((e, i) => {
      if (!e.active) return;
      const a = nodes[e.source];
      const b = nodes[e.target];
      const live = reachable.has(e.source) && reachable.has(e.target);
      for (let j = 0; j < 2; j++) {
        let u = (t + i * 0.137 + j * 0.5) % 1;
        if (j === 1) u = 1 - u;
        const off = j === 0 ? 0.05 : -0.05;
        const dx = toX(b.x) - toX(a.x);
        const dz = toZ(b.y) - toZ(a.y);
        const len = Math.hypot(dx, dz) || 1;
        dummy.position.set(
          toX(a.x) + dx * u + (-dz / len) * off,
          0.12,
          toZ(a.y) + dz * u + (dx / len) * off
        );
        dummy.rotation.set(0, -Math.atan2(dz, dx), 0);
        dummy.updateMatrix();
        ref.current.setMatrixAt(k, dummy.matrix);
        ref.current.setColorAt(k, color.set(live ? "#7dff9a" : "#ffb000"));
        k++;
      }
    });
    ref.current.count = k;
    ref.current.instanceMatrix.needsUpdate = true;
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[null, null, 64]} frustumCulled={false} layers={FX_LAYER}>
      <boxGeometry args={[0.1, 0.05, 0.06]} />
      <meshBasicMaterial color="#ffffff" />
    </instancedMesh>
  );
}

function Node({ node, reachable, hub }) {
  const mat = useRef();
  useFrame((state) => {
    if (!mat.current || reachable) return;
    const k = 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 6);
    mat.current.color.setRGB(0.6 + 0.4 * k, 0.2 + 0.15 * k, 0.18);
  });
  return (
    <group position={[toX(node.x), 0, toZ(node.y)]}>
      <mesh position={[0, 0.08, 0]}>
        <cylinderGeometry args={[0.16, 0.16, 0.12, 8]} />
        <meshLambertMaterial ref={mat} color={reachable ? "#e9f3ec" : "#ff5f57"} />
      </mesh>
      {hub && (
        <mesh position={[0, 0.34, 0]}>
          <boxGeometry args={[0.12, 0.42, 0.12]} />
          <meshLambertMaterial color="#7dff9a" />
        </mesh>
      )}
    </group>
  );
}

function RoadScene({ model, reduced }) {
  const { habitatPatches, nodes, edges, toggleEdge } = model;
  const [hover, setHover] = useState(null);
  const texture = useMemo(() => habitatTexture(habitatPatches), [habitatPatches]);
  useEffect(() => () => texture.dispose(), [texture]);
  const trees = useMemo(() => forestFor(habitatPatches), [habitatPatches]);
  const reachable = useMemo(() => reachableFromHub(nodes, edges), [nodes, edges]);
  const impacts = useMemo(
    () => edges.map((e) => edgeImpact(e, nodes, habitatPatches)),
    [edges, nodes, habitatPatches]
  );

  const trunks = useRef();
  const crowns = useRef();
  useEffect(() => {
    const d = new THREE.Object3D();
    const c = new THREE.Color();
    trees.forEach((t, i) => {
      d.position.set(t.x, t.h / 2, t.z);
      d.scale.set(1, t.h, 1);
      d.updateMatrix();
      trunks.current?.setMatrixAt(i, d.matrix);
      d.position.set(t.x, t.h + 0.1, t.z);
      d.scale.set(1, 1, 1);
      d.updateMatrix();
      crowns.current?.setMatrixAt(i, d.matrix);
      crowns.current?.setColorAt(i, c.set(t.tone > 0.5 ? "#3fae45" : "#2b7d3a"));
    });
    if (trunks.current) trunks.current.instanceMatrix.needsUpdate = true;
    if (crowns.current) {
      crowns.current.instanceMatrix.needsUpdate = true;
      if (crowns.current.instanceColor) crowns.current.instanceColor.needsUpdate = true;
    }
  }, [trees]);

  return (
    <>
      <ambientLight intensity={0.55} />
      <directionalLight position={[4, 10, 6]} intensity={1.3} />
      <directionalLight position={[-6, 4, -3]} intensity={0.3} color="#b8c7ff" />

      <mesh position={[0, -0.12, 0]}>
        <boxGeometry args={[10.4, 0.24, 6.65]} />
        <meshLambertMaterial color="#0c1510" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.001, 0]}>
        <planeGeometry args={[10, 6.25]} />
        <meshLambertMaterial map={texture} />
      </mesh>

      <instancedMesh ref={trunks} args={[null, null, Math.max(1, trees.length)]}>
        <boxGeometry args={[0.05, 1, 0.05]} />
        <meshLambertMaterial color="#5c4029" />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[null, null, Math.max(1, trees.length)]}>
        <boxGeometry args={[0.2, 0.2, 0.2]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>

      {edges.map((e, i) => (
        <Segment
          key={i}
          edge={e}
          index={i}
          nodes={nodes}
          impact={impacts[i]}
          hovered={hover === i}
          onToggle={toggleEdge}
          onHover={setHover}
        />
      ))}
      {nodes.map((n) => (
        <Node key={n.id} node={n} hub={n.id === 0} reachable={reachable.has(n.id)} />
      ))}
      <Traffic nodes={nodes} edges={edges} reachable={reachable} reduced={reduced} />
    </>
  );
}

const IMPACT_COLOR = { LOW: "#4ad34a", MEDIUM: "#ffd700", HIGH: "#ff5f57" };

export function RoadPlanner() {
  const model = useRoadModel();
  const reduced = useReducedMotion();
  const coarse = useCoarsePointer();
  const { isConnected, habitatImpact, edges, nodes } = model;
  const built = edges.filter((e) => e.active).length;

  return (
    <Stage
      title="How to design road systems that balance traffic efficiency and ecological impact?"
      status="SIM"
      height="var(--slide-stage-h, 420px)"
      hud={
        <>
          <div className="rs-hud__tl">
            <div className="rs-hud__name">ROAD NETWORK GRAPH</div>
            <div className="rs-hud__sub">
              {nodes.length} NODES · {built}/{edges.length} SEGMENTS BUILT
            </div>
          </div>
          <div className="rs-hud__tr">
            <HudStat
              label="EFFICIENCY"
              value={isConnected ? "CONNECTED" : "DISCONNECTED"}
              tone={isConnected ? "#4ad34a" : "#ff5f57"}
            />
            <HudStat label="HABITAT IMPACT" value={habitatImpact} tone={IMPACT_COLOR[habitatImpact]} />
          </div>
          <div className="rs-hud__bl">
            <span className="rs-legend">
              <span><i style={{ background: "#3fae45" }} /> HABITAT</span>
              <span><i style={{ background: "#dfe7e1" }} /> ROAD</span>
              <span>
                <i style={{ background: "#ffd23f" }} />
                <i style={{ background: "#ff5f57" }} /> CUTS HABITAT
              </span>
              <span><i style={{ background: "#7dff9a" }} /> HUB</span>
            </span>
          </div>
        </>
      }
      controls={
        <div className="rs-ctl rs-ctl--hint">
          <span className="rs-blink">&gt;</span> CLICK A SEGMENT TO BUILD OR REMOVE A ROAD
          {!coarse && <span className="rs-ctl__aside">DRAG TO TILT</span>}
        </div>
      }
    >
      <CameraRig
        target={[0, 0.2, 0]}
        distance={24}
        azimuth={0.42}
        elevation={0.8}
        bounds={[-5.1, 0, -3.25, 5.1, 0.6, 3.25]}
        padding={1.07}
        reduced={reduced}
        drag={!coarse}
      />
      {nodes.length > 0 && <RoadScene model={model} reduced={reduced} />}
    </Stage>
  );
}
