import React, { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { PanelBar, StageScreen, HudStat, PixelButton } from "./Stage";
import { OptimizationFlow } from "./OptimizationFlow";
import { CameraRig, FX_LAYER } from "../lib/pixel";
import { damp, useCoarsePointer, useReducedMotion } from "../lib/utils";
import { flowField, hypervolume, makeSite, MAX_GI, normalise, Nsga2, SITE_N } from "../lib/nsga2";

const POP = 60;
const STEPS = [
  { label: "DECISION VARIABLES", detail: `${SITE_N * SITE_N} cells, one bit each · 6 blocked · at most ${MAX_GI} GI` },
  { label: "GENERATE SOLUTIONS", detail: `${POP} random candidate plans` },
  { label: "EVALUATE OBJECTIVES", detail: "cost · outlet runoff · habitat deficit" },
  { label: "NSGA-II", detail: "objective vectors go to the algorithm" },
  { label: "NON-DOMINATED SORTING", detail: "rank plans front by front" },
  { label: "SELECTION · CROSSOVER · MUTATION", detail: `${POP} offspring from tournament winners` },
  { label: "UPDATE DECISION VARIABLES", detail: `best ${POP} of ${POP * 2} survive to the next generation` },
];
const STEP_SEC = 1.8;
const FAST_GENS = 30;
const FAST_SEC = 0.24;
const HOLD_SEC = 8;
const SIZE = 4; // world size of the objective cube

const TONES = {
  raw: new THREE.Color("#5d6b62"),
  r1: new THREE.Color("#7dff9a"),
  r2: new THREE.Color("#2fbf71"),
  r3: new THREE.Color("#1f8a55"),
  rN: new THREE.Color("#3b5446"),
  child: new THREE.Color("#ffb000"),
  dead: new THREE.Color("#ff5f57"),
};
const toneForRank = (r) => (r === 1 ? "r1" : r === 2 ? "r2" : r === 3 ? "r3" : "rN");
const HOLD_PICKS = [
  ["cheapest", "CHEAPEST"],
  ["leastRunoff", "LEAST RUNOFF"],
  ["bestHabitat", "BEST HABITAT"],
  ["knee", "BALANCED (KNEE)"],
];

/**
 * Runs the NSGA-II engine on a schedule: one generation explained step by
 * step (in sync with the flowchart), a fast-forward, then a hold on the
 * converged front before starting over on a new site. It owns the point
 * cloud the 3D scene draws; React only hears about step changes.
 */
class LabDirector {
  constructor() {
    this.points = new Map();
    this.clock = 0;
    this.cycle = 0;
    this.seed = 3;
    this.onChange = () => {};
    this.reset();
  }

  reset() {
    this.seed += 1;
    this.cycle += 1;
    this.site = makeSite(this.seed * 7919);
    this.ga = new Nsga2(this.site, { popSize: POP, seed: this.seed * 131 });
    this.points.clear();
    this.phase = "explain";
    this.t = 0;
    this.fastDone = 0;
    this.holdPick = 0;
    this.enterStep(0);
  }

  pos(f) {
    const n = normalise(this.site, f);
    return new THREE.Vector3(n[0] * SIZE, n[1] * SIZE, n[2] * SIZE);
  }

  cloud() {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * 0.9;
    return new THREE.Vector3(SIZE / 2 + Math.cos(a) * r, SIZE + 0.9 + Math.random() * 0.5, SIZE / 2 + Math.sin(a) * r);
  }

  add(ind, from, tone, target) {
    this.points.set(ind.id, {
      id: ind.id,
      ind,
      pos: from.clone(),
      target: (target || from).clone(),
      color: TONES[tone].clone(),
      tone,
      flashUntil: tone === "child" ? this.clock + 0.9 : 0,
      scale: 0.01,
      targetScale: 1,
      kick: 0,
      dieAt: null,
    });
  }

  spawnOffspring(kids, flash) {
    kids.forEach((k) => {
      const [a, b] = k.parents.map((id) => this.points.get(id));
      const from = a && b ? a.pos.clone().add(b.pos).multiplyScalar(0.5) : this.pos(k.f);
      this.add(k, from, "child", this.pos(k.f));
      this.points.get(k.id).flashUntil = this.clock + flash;
    });
  }

  survive() {
    const { dead } = this.ga.survive();
    dead.forEach((ind) => {
      const p = this.points.get(ind.id);
      if (!p) return;
      p.tone = "dead";
      p.flashUntil = 0;
      p.dieAt = this.clock;
      p.targetScale = 0;
    });
    this.ga.pop.forEach((ind) => {
      const p = this.points.get(ind.id);
      if (p) p.tone = toneForRank(ind.rank);
    });
  }

  enterStep(i) {
    this.step = i;
    if (i === 1) {
      this.ga.init().forEach((ind) => this.add(ind, this.cloud(), "raw"));
    } else if (i === 2) {
      this.ga.pop.forEach((ind) => this.points.get(ind.id).target.copy(this.pos(ind.f)));
    } else if (i === 3) {
      this.points.forEach((p) => { p.kick = 1; });
    } else if (i === 4) {
      this.ga.pop.forEach((ind) => { this.points.get(ind.id).tone = toneForRank(ind.rank); });
    } else if (i === 5) {
      this.spawnOffspring(this.ga.breed(), STEP_SEC * 0.6);
      // Survival is decided on parents + offspring together.
      const ranks = this.ga.combinedRanks();
      this.points.forEach((p) => {
        if (ranks.has(p.id)) p.tone = toneForRank(ranks.get(p.id));
      });
    } else if (i === 6) {
      this.survive();
    }
    this.onChange();
  }

  fastGeneration() {
    this.spawnOffspring(this.ga.breed(), FAST_SEC * 0.7);
    this.survive();
  }

  // Run the whole schedule silently and land on the converged front, for
  // reduced motion and for the "skip" control.
  skipToHold() {
    if (this.phase === "explain" && this.step < 1) this.enterStep(1);
    while (this.ga.gen < FAST_GENS + 1) {
      this.ga.breed();
      this.ga.survive();
    }
    this.points.clear();
    this.ga.pop.forEach((ind) => this.add(ind, this.pos(ind.f), toneForRank(ind.rank)));
    this.points.forEach((p) => { p.scale = 1; });
    this.phase = "hold";
    this.t = 0;
    this.holdPick = 0;
    this.onChange();
  }

  tick(dt) {
    this.clock += dt;
    this.t += dt;
    if (this.phase === "explain") {
      if (this.t >= STEP_SEC) {
        this.t -= STEP_SEC;
        if (this.step < 6) this.enterStep(this.step + 1);
        else {
          this.phase = "fast";
          this.onChange();
        }
      }
    } else if (this.phase === "fast") {
      if (this.t >= FAST_SEC) {
        this.t -= FAST_SEC;
        this.fastGeneration();
        this.fastDone += 1;
        if (this.fastDone >= FAST_GENS) {
          this.phase = "hold";
          this.t = 0;
          this.holdPick = 0;
        }
        this.onChange();
      }
    } else if (this.phase === "hold") {
      if (this.t >= HOLD_SEC) this.reset();
      else {
        const pick = Math.min(HOLD_PICKS.length - 1, Math.floor(this.t / (HOLD_SEC / HOLD_PICKS.length)));
        if (pick !== this.holdPick) {
          this.holdPick = pick;
          this.onChange();
        }
      }
    }
    this.points.forEach((p, id) => {
      if (p.dieAt !== null && this.clock - p.dieAt > 0.55) this.points.delete(id);
    });
  }

  snapshot() {
    const front = this.ga.pop.length ? this.ga.front() : [];
    const plans = {};
    if (front.length) {
      const by = (k) => front.reduce((a, b) => (b.f[k] < a.f[k] ? b : a));
      plans.cheapest = by(0);
      plans.leastRunoff = by(1);
      plans.bestHabitat = by(2);
      plans.knee = front.reduce((a, b) => {
        const na = normalise(this.site, a.f);
        const nb = normalise(this.site, b.f);
        return nb[0] ** 2 + nb[1] ** 2 + nb[2] ** 2 < na[0] ** 2 + na[1] ** 2 + na[2] ** 2 ? b : a;
      });
    }
    return {
      phase: this.phase,
      step: this.step,
      gen: this.ga.gen,
      cycle: this.cycle,
      frontSize: front.length,
      hv: this.step >= 2 || this.phase !== "explain" ? hypervolume(this.site, front) : 0,
      site: this.site,
      plans,
      holdPick: this.holdPick,
    };
  }
}

// ── 3D ──────────────────────────────────────────────────────────────────

function gridLines(size, step, plane) {
  const pts = [];
  for (let v = 0; v <= size + 1e-6; v += step) {
    if (plane === "xz") {
      pts.push(v, 0, 0, v, 0, size, 0, 0, v, size, 0, v);
    } else if (plane === "xy") {
      pts.push(v, 0, size, v, size, size, 0, v, size, size, v, size);
    } else {
      pts.push(size, v, 0, size, v, size, size, 0, v, size, size, v);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  return g;
}

function Frame() {
  const geos = useMemo(() => ["xz", "xy", "yz"].map((p) => gridLines(SIZE, 1, p)), []);
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos]);
  return (
    <group>
      {geos.map((g, i) => (
        <lineSegments key={i} geometry={g} layers={FX_LAYER}>
          <lineBasicMaterial color={i === 0 ? "#1f3a2a" : "#15281d"} />
        </lineSegments>
      ))}
      {/* axes: cost (x), outlet runoff (y), habitat deficit (z) */}
      <mesh position={[SIZE / 2, 0, 0]}>
        <boxGeometry args={[SIZE, 0.06, 0.06]} />
        <meshLambertMaterial color="#ffd23f" />
      </mesh>
      <mesh position={[0, SIZE / 2, 0]}>
        <boxGeometry args={[0.06, SIZE, 0.06]} />
        <meshLambertMaterial color="#60a5fa" />
      </mesh>
      <mesh position={[0, 0, SIZE / 2]}>
        <boxGeometry args={[0.06, 0.06, SIZE]} />
        <meshLambertMaterial color="#4ad34a" />
      </mesh>
      <mesh position={[0, 0, 0]}>
        <boxGeometry args={[0.2, 0.2, 0.2]} />
        <meshLambertMaterial color="#ffffff" />
      </mesh>
      <Html position={[SIZE + 0.35, 0, 0]} center style={{ pointerEvents: "none" }}>
        <span className="rs-axis" style={{ color: "#ffd23f" }}>COST</span>
      </Html>
      <Html position={[0, SIZE + 0.35, 0]} center style={{ pointerEvents: "none" }}>
        <span className="rs-axis" style={{ color: "#60a5fa" }}>RUNOFF</span>
      </Html>
      <Html position={[0, 0, SIZE + 0.4]} center style={{ pointerEvents: "none" }}>
        <span className="rs-axis rs-axis--wrap" style={{ color: "#4ad34a" }}>HABITAT DEFICIT</span>
      </Html>
      <Html position={[0, -0.32, 0]} center style={{ pointerEvents: "none" }}>
        <span className="rs-axis">IDEAL</span>
      </Html>
    </group>
  );
}

const CAP = POP * 3;

function PopulationScene({ director, pausedRef, onHover, selectedRef }) {
  const pts = useRef();
  const drops = useRef();
  const shadows = useRef();
  const marker = useRef();
  const order = useRef([]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tmp = useMemo(() => new THREE.Color(), []);
  const markerGeo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(0.3, 0.3, 0.3)), []);
  useEffect(() => () => markerGeo.dispose(), [markerGeo]);

  useFrame((state, dt) => {
    const step = Math.min(dt, 0.1);
    if (!pausedRef.current) director.tick(step);
    const now = director.clock;
    let k = 0;
    let d = 0;
    director.points.forEach((p) => {
      const lambda = director.phase === "fast" ? 12 : 5;
      p.pos.x = damp(p.pos.x, p.target.x, lambda, step);
      p.pos.y = damp(p.pos.y, p.target.y, lambda, step);
      p.pos.z = damp(p.pos.z, p.target.z, lambda, step);
      p.scale = damp(p.scale, p.targetScale, 9, step);
      p.kick = damp(p.kick, 0, 4, step);
      const tone = p.flashUntil > now ? "child" : p.tone;
      p.color.lerp(TONES[tone], 1 - Math.exp(-10 * step));
      const s = Math.max(0.001, p.scale * (1 + p.kick * 0.9));
      dummy.position.copy(p.pos);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      pts.current.setMatrixAt(k, dummy.matrix);
      pts.current.setColorAt(k, tmp.copy(p.color));
      order.current[k] = p.id;
      k++;
      if (p.tone === "r1" && p.dieAt === null && p.pos.y > 0.02 && p.pos.y <= SIZE + 0.1) {
        dummy.position.set(p.pos.x, p.pos.y / 2, p.pos.z);
        dummy.scale.set(1, p.pos.y, 1);
        dummy.updateMatrix();
        drops.current.setMatrixAt(d, dummy.matrix);
        dummy.position.set(p.pos.x, 0.01, p.pos.z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        shadows.current.setMatrixAt(d, dummy.matrix);
        d++;
      }
    });
    order.current.length = k;
    pts.current.count = k;
    pts.current.instanceMatrix.needsUpdate = true;
    if (pts.current.instanceColor) pts.current.instanceColor.needsUpdate = true;
    pts.current.computeBoundingSphere();
    drops.current.count = d;
    drops.current.instanceMatrix.needsUpdate = true;
    shadows.current.count = d;
    shadows.current.instanceMatrix.needsUpdate = true;

    const sel = selectedRef.current !== null ? director.points.get(selectedRef.current) : null;
    if (marker.current) {
      marker.current.visible = !!sel;
      if (sel) {
        marker.current.position.copy(sel.pos);
        marker.current.rotation.y = state.clock.elapsedTime * 1.2;
      }
    }
  });

  return (
    <>
      <ambientLight intensity={0.6} />
      <directionalLight position={[-6, 10, -4]} intensity={1.3} />
      <directionalLight position={[6, 3, 8]} intensity={0.35} color="#b8c7ff" />
      <Frame />
      <instancedMesh
        ref={pts}
        args={[null, null, CAP]}
        frustumCulled={false}
        onPointerMove={(e) => {
          e.stopPropagation();
          onHover(order.current[e.instanceId] ?? null);
        }}
        onPointerOut={() => onHover(null)}
      >
        <boxGeometry args={[0.13, 0.13, 0.13]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
      <instancedMesh ref={drops} args={[null, null, CAP]} frustumCulled={false} layers={FX_LAYER}>
        <boxGeometry args={[0.012, 1, 0.012]} />
        <meshBasicMaterial color="#2a6b44" transparent opacity={0.4} depthWrite={false} />
      </instancedMesh>
      <instancedMesh ref={shadows} args={[null, null, CAP]} frustumCulled={false} layers={FX_LAYER}>
        <boxGeometry args={[0.11, 0.004, 0.11]} />
        <meshBasicMaterial color="#1f5236" />
      </instancedMesh>
      <lineSegments ref={marker} geometry={markerGeo} layers={FX_LAYER}>
        <lineBasicMaterial color="#ffffff" />
      </lineSegments>
    </>
  );
}

// ── HUD pieces ──────────────────────────────────────────────────────────

const pct = (v) => `${Math.round(v * 100)}%`;

function PlanInset({ site, plan, title }) {
  const flow = useMemo(() => (plan ? flowField(site, plan.genes) : null), [site, plan]);
  if (!plan || !flow) return null;
  const maxFlow = Math.max(...flow);
  const built = plan.genes.reduce((s, v) => s + v, 0);
  return (
    <div className="rs-plan">
      <div className="rs-plan__title">
        {title} <span>· PLAN #{plan.id} · {built} GI</span>
      </div>
      <div className="rs-plan__body">
        <div className="rs-plan__grid" style={{ gridTemplateColumns: `repeat(${site.N}, 1fr)` }}>
          {site.cells.map((c) => {
            const gi = plan.genes[c.i];
            const cls = c.blocked ? "is-blocked" : gi ? "is-gi" : "";
            const style =
              !c.blocked && !gi ? { background: `rgba(96, 165, 250, ${0.1 + (flow[c.i] / maxFlow) * 0.8})` } : undefined;
            return <i key={c.i} className={`${cls}${c.to < 0 ? " is-outlet" : ""}`} style={style} />;
          })}
        </div>
        <div className="rs-plan__f">
          <span style={{ color: "#ffd23f" }}>COST {pct(plan.f[0])}</span>
          <span style={{ color: "#60a5fa" }}>RUNOFF {pct(plan.f[1])}</span>
          <span style={{ color: "#4ad34a" }}>HAB. DEFICIT {pct(plan.f[2])}</span>
        </div>
      </div>
    </div>
  );
}

export function OptimizationLab() {
  const reduced = useReducedMotion();
  const coarse = useCoarsePointer();
  const director = useMemo(() => new LabDirector(), []);
  const [ui, setUi] = useState(() => director.snapshot());
  const [paused, setPaused] = useState(false);
  const [hoverId, setHoverId] = useState(null);
  const pausedRef = useRef(false);
  const selectedRef = useRef(null);
  pausedRef.current = paused;

  useEffect(() => {
    director.onChange = () => setUi(director.snapshot());
    return () => {
      director.onChange = () => {};
    };
  }, [director]);

  useEffect(() => {
    if (reduced) {
      director.skipToHold();
      setPaused(true);
    }
  }, [reduced, director]);

  const hovered = hoverId !== null ? director.points.get(hoverId) : null;
  let selected = null;
  let selectedTitle = "";
  if (hovered && hovered.dieAt === null && ui.step >= 2) {
    selected = hovered.ind;
    selectedTitle = hovered.tone === "r1" ? "NON-DOMINATED" : "HOVERED";
  } else if (ui.phase === "hold" && ui.plans.cheapest) {
    const [key, label] = HOLD_PICKS[ui.holdPick];
    selected = ui.plans[key];
    selectedTitle = label;
  } else if (ui.step >= 4 || ui.phase !== "explain") {
    selected = ui.plans.knee || null;
    selectedTitle = "BALANCED (KNEE)";
  }
  selectedRef.current = selected ? selected.id : null;

  const phaseLabel =
    ui.phase === "explain"
      ? `STEP ${ui.step + 1}/7 · ${STEPS[ui.step].label}`
      : ui.phase === "fast"
      ? `FAST-FORWARD · GEN ${ui.gen}/${FAST_GENS + 1}`
      : "CONVERGED · FRONT 1 = OPTIMAL SPATIAL SOLUTIONS";
  const detail =
    ui.phase === "explain"
      ? STEPS[ui.step].detail
      : ui.phase === "fast"
      ? "select > cross over > mutate > sort, every generation"
      : "each bright point is a plan no other plan beats on all three objectives";

  const pips = STEPS.map((_, i) =>
    ui.phase !== "explain" ? "is-done" : i < ui.step ? "is-done" : i === ui.step ? "is-now" : ""
  );
  const fastPct = ui.phase === "fast" ? Math.min(100, (ui.gen / (FAST_GENS + 1)) * 100) : ui.phase === "hold" ? 100 : 0;

  return (
    <div className="rs-panel rs-console">
      <PanelBar title="Optimization loop · live NSGA-II run on a 6 × 6 site" status={paused ? "PAUSED" : "RUN"} />
      <div className="rs-console__panes">
        <div className="rs-console__left">
          <OptimizationFlow mode={ui.phase} step={ui.step} cycle={ui.cycle} />
          <div className="rs-console__step">
            <span className="rs-console__pips" aria-hidden="true">
              {pips.map((c, i) => (
                <i key={i} className={c} />
              ))}
            </span>
            <span className="rs-console__label">{phaseLabel}</span>
            <span className="rs-console__detail">{detail}</span>
            <span className="rs-console__gen" aria-hidden="true">
              <span style={{ width: `${fastPct}%` }} />
            </span>
          </div>
        </div>
        <StageScreen
          height="100%"
          className="rs-stage--lab"
          hud={
            <>
              <div className="rs-hud__tl">
                <div className="rs-hud__name">NSGA-II · LIVE</div>
                <div className="rs-hud__sub">
                  GEN {String(ui.gen).padStart(2, "0")} · POP {POP} · {SITE_N}×{SITE_N} SITE
                </div>
              </div>
              <div className="rs-hud__tr">
                <HudStat label="FRONT 1" value={ui.step >= 4 || ui.phase !== "explain" ? ui.frontSize : "--"} tone="#7dff9a" />
                <HudStat label="HYPERVOLUME" value={ui.hv ? ui.hv.toFixed(3) : "--"} tone="#cfeed6" />
              </div>
              <div className="rs-hud__bl">
                <PlanInset site={ui.site} plan={selected} title={selectedTitle} />
              </div>
              <div className="rs-hud__br">
                <span className="rs-legend rs-legend--stack">
                  <span><i style={{ background: "#7dff9a" }} /> FRONT 1</span>
                  <span><i style={{ background: "#2fbf71" }} /> FRONT 2</span>
                  <span><i style={{ background: "#3b5446" }} /> DOMINATED</span>
                  <span><i style={{ background: "#ffb000" }} /> OFFSPRING</span>
                  <span><i style={{ background: "#ff5f57" }} /> DISCARDED</span>
                </span>
              </div>
            </>
          }
        >
          {/* Looking in from the dominated side, roughly along the front's
              normal, so the converged front reads as a surface. */}
          <CameraRig
            target={[SIZE / 2, SIZE / 2 - 0.05, SIZE / 2]}
            distance={20}
            azimuth={0.78}
            elevation={0.52}
            bounds={[-0.3, -0.35, -0.3, SIZE + 0.3, SIZE + 0.6, SIZE + 0.3]}
            padding={1.06}
            zoomScale={0.95}
            narrowZoom={0.8}
            sway={0.32}
            swaySpeed={0.14}
            reduced={reduced}
            drag={!coarse}
            dragLimit={1.6}
          />
          <PopulationScene director={director} pausedRef={pausedRef} onHover={setHoverId} selectedRef={selectedRef} />
        </StageScreen>
      </div>
      <div className="rs-stage__controls">
        <div className="rs-ctl">
          <div className="rs-ctl__row">
            <PixelButton onClick={() => setPaused((p) => !p)} active={paused}>
              {paused ? "Play" : "Pause"}
            </PixelButton>
            <PixelButton
              onClick={() => {
                director.reset();
                setPaused(false);
              }}
            >
              New run
            </PixelButton>
            <PixelButton onClick={() => director.skipToHold()}>Skip to front</PixelButton>
            <span className="rs-ctl__aside">HOVER A POINT TO SEE ITS PLAN{!coarse && " · DRAG TO ROTATE"}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
