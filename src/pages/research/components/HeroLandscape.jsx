import React, { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { AsciiPass, buildGlyphAtlas } from "../lib/ascii";
import { clamp, damp, fbm, hash2, hasWebGL, useInView, useReducedMotion } from "../lib/utils";
import { CanvasBoundary } from "./Stage";
import { useDeck } from "../lib/deck";

const N = 40; // voxel columns per side
const HALF = N / 2;
const WATER = 1.4;
const SLAB = 2.2;
const CELL_W = 8;
const CELL_H = 16;

const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Meandering river crossing the site diagonally.
const riverZ = (x) => 5.5 * Math.sin(x * 0.17 + 0.6) + x * 0.3 - 1.5;
const riverDist = (x, z) => Math.abs(z - riverZ(x)) / Math.sqrt(1 + 0.3 * 0.3);
const CITY = { x: 8.5, z: -8.5, r: 7.5 };

// Palette doubles as the ink classes the ASCII pass reads by hue: neutral
// earth and buildings print in ink, saturated greens as vegetation, blues
// as water, the orange roofs as the warm accent.
const COLORS = {
  low: new THREE.Color("#dcd8ca"),
  mid: new THREE.Color("#cdc7b5"),
  high: new THREE.Color("#bab39f"),
  street: new THREE.Color("#e6e4dc"),
  building: new THREE.Color("#8f948f"),
  roof: new THREE.Color("#d9653b"),
  water: new THREE.Color("#2f6fc4"),
  tree: new THREE.Color("#3f9a3a"),
  treeHi: new THREE.Color("#5cc04c"),
  rain: new THREE.Color("#29c4d6"), // cyan: its own glyph ramp
};

function buildWorld() {
  const cells = [];
  for (let gx = 0; gx < N; gx++) {
    for (let gz = 0; gz < N; gz++) {
      const x = gx - HALF + 0.5;
      const z = gz - HALF + 0.5;
      let h = 1.2 + fbm(x * 0.052 + 11, z * 0.052 + 5, 3) * 10;
      const d = riverDist(x, z);
      h -= 5.2 * Math.exp(-(d * d) / 30);
      const dc = Math.hypot(x - CITY.x, z - CITY.z);
      const cityK = smoothstep(CITY.r + 2.5, CITY.r - 1.5, dc);
      h = h * (1 - cityK) + 3.2 * cityK;
      const water = d < 1.7;
      if (water) h = Math.min(h, WATER - 0.35);
      h = Math.max(0.5, Math.round(h * 2) / 2);
      const inCity = dc < CITY.r && !water && d > 2.4;
      const street = inCity && ((gx + 1) % 4 === 0 || (gz + 2) % 4 === 0);
      cells.push({ gx, gz, x, z, h, d, water, inCity, street });
    }
  }
  return cells;
}

function HeroScene({ onReadout, onGrow, reduced, scrollRef, pointer }) {
  const { gl, camera, size, scene } = useThree();
  const world = useMemo(buildWorld, []);
  const pass = useMemo(() => new AsciiPass(), []);
  const terrain = useRef();
  const waterRef = useRef();
  const bodies = useRef();
  const crowns = useRef();
  const rainRef = useRef();
  const rings = useRef();
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const lens = useRef(0);
  const lastCell = useRef(-1);
  const orbit = useRef({ az: 0.9, parX: 0, parY: 0 });

  // Buildings, trees and the cells GI can still grow into.
  const layout = useMemo(() => {
    const buildings = [];
    const trees = [];
    const candidates = [];
    world.forEach((c, i) => {
      if (c.inCity && !c.street) {
        const k = hash2(c.gx, c.gz, 5);
        if (k < 0.12) {
          trees.push({ cell: i, y: c.h, s: 1, grown: true });
        } else {
          buildings.push({
            cell: i,
            y: c.h,
            hgt: 1.2 + hash2(c.gx, c.gz, 9) * 4.8,
            warm: hash2(c.gx, c.gz, 13) > 0.8,
            alive: true,
          });
          if (c.d < 7) candidates.push({ kind: "building", idx: buildings.length - 1, cell: i });
        }
      } else if (!c.water && !c.inCity) {
        const k = hash2(c.gx, c.gz, 21);
        if (c.d > 1.7 && c.d < 3.6 && k < 0.55) trees.push({ cell: i, y: c.h, s: 1, grown: true });
        else if (c.d >= 3.6 && k < 0.06) trees.push({ cell: i, y: c.h, s: 1, grown: true });
        else if (c.d >= 1.7 && c.d < 6 && k > 0.8) candidates.push({ kind: "slope", cell: i });
      }
    });
    candidates.sort((a, b) => hash2(a.cell, 1, 3) - hash2(b.cell, 1, 3));
    return { buildings, trees, candidates, next: 0 };
  }, [world]);

  useEffect(() => {
    if (onGrow) onGrow(layout.trees.length);
  }, [layout, onGrow]);

  const rain = useMemo(
    () =>
      Array.from({ length: 420 }, (_, i) => ({
        x: (hash2(i, 1, 77) - 0.5) * N,
        z: (hash2(i, 2, 77) - 0.5) * N,
        y: hash2(i, 3, 77) * 26,
        v: 20 + hash2(i, 4, 77) * 8,
      })),
    []
  );
  const ripple = useRef([]);

  useEffect(() => () => pass.dispose(), [pass]);

  // Glyph atlas, rebuilt once the pixel font has actually loaded.
  useEffect(() => {
    let alive = true;
    const make = () => {
      if (!alive) return;
      const atlas = buildGlyphAtlas(CELL_W, CELL_H);
      pass.setAtlas(atlas);
    };
    make();
    if (document.fonts && document.fonts.load) {
      document.fonts
        .load(`${CELL_H}px PixelMono`)
        .then(make)
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [pass]);

  useEffect(() => {
    pass.setSize(size.width, size.height, CELL_W, CELL_H);
  }, [pass, size.width, size.height]);

  // Static voxels.
  useEffect(() => {
    const col = new THREE.Color();
    // Each column is a shallow slab under its surface rather than a full
    // pillar: the terraces still close up, but the block's outer walls stay
    // low instead of printing as a wall of dense glyphs.
    world.forEach((c, i) => {
      const slab = Math.min(c.h, SLAB);
      dummy.position.set(c.x, c.h - slab / 2, c.z);
      dummy.scale.set(1, slab, 1);
      dummy.updateMatrix();
      terrain.current.setMatrixAt(i, dummy.matrix);
      if (c.street) col.copy(COLORS.street);
      else if (c.h > 6) col.copy(COLORS.high);
      else if (c.h > 3) col.copy(COLORS.mid);
      else col.copy(COLORS.low);
      terrain.current.setColorAt(i, col);
    });
    terrain.current.instanceMatrix.needsUpdate = true;
    terrain.current.instanceColor.needsUpdate = true;
    let w = 0;
    world.forEach((c) => {
      if (!c.water) return;
      dummy.position.set(c.x, WATER - 0.15, c.z);
      dummy.scale.set(1, 0.3, 1);
      dummy.updateMatrix();
      waterRef.current.setMatrixAt(w++, dummy.matrix);
    });
    waterRef.current.count = w;
    waterRef.current.instanceMatrix.needsUpdate = true;
  }, [world, dummy]);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const step = Math.min(dt, 0.1);
    const o = orbit.current;

    // Camera: slow orbit, lean toward the pointer, rise as the hero scrolls
    // away. The target is offset along the screen's right vector so the
    // landscape sits beside the headline rather than under it.
    if (!reduced) o.az += step * 0.035;
    o.parX = damp(o.parX, pointer.current.inside ? pointer.current.nx : 0, 2.5, step);
    o.parY = damp(o.parY, pointer.current.inside ? pointer.current.ny : 0, 2.5, step);
    const scroll = scrollRef.current;
    const az = o.az + o.parX * 0.16;
    const el = 0.7 + o.parY * 0.06 + scroll * 0.22;
    const wide = size.width > 900;
    const zoomBase = wide
      ? Math.min(size.width * 0.6, size.height * 1.3) / 58
      : Math.min(size.width * 0.9, size.height * 0.52) / 54;
    const zoom = zoomBase * (1 + scroll * 0.25);
    // Aim left of (or below) the landscape so it lands right of (or above)
    // the headline: the offset is a share of the screen, in world units.
    const right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
    const up = new THREE.Vector3(-Math.sin(el) * Math.sin(az), Math.cos(el), -Math.sin(el) * Math.cos(az));
    const target = new THREE.Vector3(0, 2.5, 0);
    if (wide) target.addScaledVector(right, (-0.2 * size.width) / zoom);
    else target.addScaledVector(up, (-0.33 * size.height) / zoom);
    camera.position.set(
      target.x + 60 * Math.cos(el) * Math.sin(az),
      target.y + 60 * Math.sin(el),
      target.z + 60 * Math.cos(el) * Math.cos(az)
    );
    camera.lookAt(target);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();

    // Rain.
    if (rainRef.current) {
      rain.forEach((r, i) => {
        if (!reduced) r.y -= r.v * step;
        if (r.y < 1) r.y += 26;
        dummy.position.set(r.x, r.y, r.z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        rainRef.current.setMatrixAt(i, dummy.matrix);
      });
      rainRef.current.instanceMatrix.needsUpdate = true;
    }

    // Green infrastructure keeps growing: every couple of seconds a block
    // near the river turns into a park or a bare slope gets planted.
    const L = layout;
    if (!reduced && L.next < L.candidates.length && t > (L.nextAt || 2.5)) {
      const cand = L.candidates[L.next++];
      const c = world[cand.cell];
      if (cand.kind === "building") L.buildings[cand.idx].alive = false;
      L.trees.push({ cell: cand.cell, y: c.h, s: 0.01, grown: false });
      ripple.current.push({ x: c.x, y: c.h + 0.1, z: c.z, t0: t });
      L.nextAt = t + 1.7 + hash2(L.next, 2, 2) * 1.2;
      if (onGrow) onGrow(L.trees.length);
    }

    if (bodies.current) {
      let b = 0;
      const col = new THREE.Color();
      L.buildings.forEach((bd) => {
        bd.k = damp(bd.k ?? 1, bd.alive ? 1 : 0, 4, step);
        if (bd.k < 0.02) return;
        const c = world[bd.cell];
        const hh = bd.hgt * bd.k;
        dummy.position.set(c.x, bd.y + hh / 2, c.z);
        dummy.scale.set(0.84, hh, 0.84);
        dummy.updateMatrix();
        bodies.current.setMatrixAt(b, dummy.matrix);
        bodies.current.setColorAt(b, col.copy(bd.warm ? COLORS.roof : COLORS.building));
        b++;
      });
      bodies.current.count = b;
      bodies.current.instanceMatrix.needsUpdate = true;
      if (bodies.current.instanceColor) bodies.current.instanceColor.needsUpdate = true;
    }

    if (crowns.current) {
      const col = new THREE.Color();
      let k = 0;
      L.trees.forEach((tr, i) => {
        tr.s = damp(tr.s, 1, 3, step);
        const c = world[tr.cell];
        const sway = reduced ? 0 : Math.sin(t * 1.3 + i) * 0.04;
        const s = tr.s * (0.75 + hash2(tr.cell, 7, 1) * 0.45);
        dummy.position.set(c.x + sway, tr.y + 0.55 * s, c.z);
        dummy.scale.set(0.8 * s, 1.1 * s, 0.8 * s);
        dummy.updateMatrix();
        crowns.current.setMatrixAt(k, dummy.matrix);
        crowns.current.setColorAt(k, col.copy(tr.s < 0.97 ? COLORS.treeHi : COLORS.tree));
        k++;
      });
      crowns.current.count = k;
      crowns.current.instanceMatrix.needsUpdate = true;
      if (crowns.current.instanceColor) crowns.current.instanceColor.needsUpdate = true;
    }

    if (rings.current) {
      let k = 0;
      ripple.current = ripple.current.filter((r) => t - r.t0 < 1.6);
      ripple.current.forEach((r) => {
        const a = (t - r.t0) / 1.6;
        const s = 0.6 + a * 4.5;
        dummy.position.set(r.x, r.y, r.z);
        dummy.scale.set(s, 1, s);
        dummy.updateMatrix();
        rings.current.setMatrixAt(k++, dummy.matrix);
      });
      rings.current.count = k;
      rings.current.instanceMatrix.needsUpdate = true;
    }

    // Lens radius eases in while the pointer is over the landscape.
    lens.current = damp(lens.current, pointer.current.inside && !reduced ? 104 : 0, 8, step);
    const u = pass.material.uniforms;
    u.uLens.value = lens.current;
    u.uMouse.value.set(pointer.current.x, size.height - pointer.current.y);
    u.uFade.value = 1 - scroll * 0.55;

    pass.render(gl, scene, camera);
  }, 1);

  return (
    <>
      {/* On the dark screen, light prints dense: keep the key moderate so lit
          tops read as mid-weight glyphs, not solid blocks, and let fog fade
          the far side into sparse dots. */}
      <ambientLight intensity={0.55} />
      <directionalLight position={[-20, 30, 10]} intensity={2.3} />
      <directionalLight position={[20, 8, -14]} intensity={0.4} />
      <fog attach="fog" args={["#000000", 62, 118]} />
      <instancedMesh
        ref={terrain}
        args={[null, null, world.length]}
        onPointerMove={(e) => {
          const c = world[e.instanceId];
          if (!c || lastCell.current === e.instanceId) return;
          lastCell.current = e.instanceId;
          onReadout({
            x: c.gx,
            z: c.gz,
            elev: c.water ? WATER : c.h,
            use: c.water
              ? "RIVER"
              : c.street
                ? "STREET"
                : c.inCity
                  ? "URBAN BLOCK"
                  : c.d < 3.6
                    ? "RIPARIAN BUFFER"
                    : c.h > 6
                      ? "RIDGE"
                      : "SLOPE",
          });
        }}
        onPointerOut={() => {
          lastCell.current = -1;
          onReadout(null);
        }}
      >
        <boxGeometry args={[1, 1, 1]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
      <instancedMesh ref={waterRef} args={[null, null, world.length]} raycast={() => null}>
        <boxGeometry args={[1, 1, 1]} />
        <meshLambertMaterial color={COLORS.water} />
      </instancedMesh>
      <instancedMesh ref={bodies} args={[null, null, 400]} frustumCulled={false} raycast={() => null}>
        <boxGeometry args={[1, 1, 1]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
      <instancedMesh ref={crowns} args={[null, null, 900]} frustumCulled={false} raycast={() => null}>
        <boxGeometry args={[1, 1, 1]} />
        <meshLambertMaterial color="#ffffff" />
      </instancedMesh>
      <instancedMesh ref={rainRef} args={[null, null, rain.length]} frustumCulled={false} raycast={() => null}>
        <boxGeometry args={[0.07, 1.3, 0.07]} />
        <meshBasicMaterial color={COLORS.rain} />
      </instancedMesh>
      <instancedMesh ref={rings} args={[null, null, 16]} frustumCulled={false} raycast={() => null}>
        <cylinderGeometry args={[1, 1, 0.12, 24, 1, true]} />
        <meshBasicMaterial color="#3f9a3a" side={THREE.DoubleSide} />
      </instancedMesh>
    </>
  );
}

/**
 * The hero landscape. Owns the pointer (for the lens and readout) and the
 * hero's scroll progress; stops rendering once the hero leaves the screen.
 */
export function HeroLandscape({ onReadout, onGrow }) {
  const wrap = useRef(null);
  const reduced = useReducedMotion();
  const visible = useInView(wrap, "0px");
  const moving = useDeck((st) => st.moving); // hold the frame while slides change
  const scrollRef = useRef(0);
  const pointer = useRef({ x: -9999, y: -9999, nx: 0, ny: 0, inside: false });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const onScroll = () => {
      const r = el.getBoundingClientRect();
      scrollRef.current = clamp(-r.top / Math.max(1, r.height), 0, 1);
    };
    const onMove = (e) => {
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const inside = x >= 0 && y >= 0 && x <= r.width && y <= r.height;
      pointer.current = { x, y, nx: (x / r.width) * 2 - 1, ny: (y / r.height) * 2 - 1, inside };
    };
    const onLeave = () => {
      pointer.current = { ...pointer.current, inside: false };
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    setReady(true);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return (
    <div className="rs-hero__canvas" ref={wrap}>
      {ready && hasWebGL() && (
        <CanvasBoundary fallback={null}>
          <Canvas
            orthographic
            flat
            dpr={1}
            frameloop={visible && !moving ? "always" : "never"}
            camera={{ position: [40, 40, 40], zoom: 20, near: 1, far: 200 }}
            gl={{ antialias: false, alpha: true, powerPreference: "high-performance" }}
            fallback={null}
          >
            <HeroScene
              onReadout={onReadout}
              onGrow={onGrow}
              reduced={reduced}
              scrollRef={scrollRef}
              pointer={pointer}
            />
          </Canvas>
        </CanvasBoundary>
      )}
    </div>
  );
}
