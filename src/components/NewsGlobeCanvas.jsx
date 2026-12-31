"use client";
import React, { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { AsciiRenderer } from "@react-three/drei";
import * as THREE from "three";
import { LAND } from "./worldLand";

/**
 * The canvas of the news page's ASCII globe (see NewsGlobe), using the same
 * drei AsciiRenderer that drives the model viewer in the portfolio. It is a
 * bundle of its own, so a phone, where the globe is hidden, never
 * downloads three.js for this page.
 *
 * The sphere's spin is driven by window scroll rather than a timer, so the
 * globe turns as you read down the journal. Landmasses are rasterised into an
 * equirectangular canvas texture at mount; a directional light supplies the
 * terminator, which is what gives the ASCII pass its shading gradient.
 */

const TEX_W = 2048;
const TEX_H = 1024;

// Character cell geometry is only square if the font's advance is exactly half
// its size AND letter-spacing is zeroed — see the `!important` overrides in the
// news stylesheet. Font size resolves to 2 / resolution, so 0.25 gives 8px,
// which lands on PixelOperatorMono's native grid.
const RESOLUTION = 0.25;

const lonX = (lon) => ((lon + 180) / 360) * TEX_W;
const latY = (lat) => ((90 - lat) / 180) * TEX_H;

function buildEarthTexture() {
  const c = document.createElement("canvas");
  c.width = TEX_W;
  c.height = TEX_H;
  const ctx = c.getContext("2d");

  // Ocean. Dark, but not black — the ASCII ramp needs somewhere to sit so the
  // sea reads as sparse stipple rather than a hole.
  ctx.fillStyle = "#12241a";
  ctx.fillRect(0, 0, TEX_W, TEX_H);

  // Graticule, a touch brighter than the ocean so the sphere keeps its
  // structure on the water hemispheres.
  ctx.strokeStyle = "#1d3527";
  ctx.lineWidth = 2;
  for (let lon = -180; lon <= 180; lon += 15) {
    ctx.beginPath();
    ctx.moveTo(lonX(lon), 0);
    ctx.lineTo(lonX(lon), TEX_H);
    ctx.stroke();
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    ctx.beginPath();
    ctx.moveTo(0, latY(lat));
    ctx.lineTo(TEX_W, latY(lat));
    ctx.stroke();
  }

  // Land.
  ctx.fillStyle = "#eaf2e2";
  for (const ring of LAND) {
    ctx.beginPath();
    ring.forEach(([lon, lat], i) => {
      const x = lonX(lon);
      const y = latY(lat);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function Earth({ scrollRef }) {
  const spin = useRef(null);
  const texture = useMemo(buildEarthTexture, []);
  const rot = useRef(0);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => () => texture.dispose(), [texture]);

  // The canvas renders on demand: every frame rewrites the ASCII table in
  // the DOM, so it only draws while scrolling turns the globe.
  useEffect(() => {
    window.addEventListener("scroll", invalidate, { passive: true });
    return () => window.removeEventListener("scroll", invalidate);
  }, [invalidate]);

  useFrame((_, delta) => {
    if (!spin.current) return;
    // One full turn per ~4200px of scrolling, damped so it eases rather than
    // snapping when the wheel is flicked.
    const target = scrollRef.current * 0.0015;
    rot.current += (target - rot.current) * Math.min(1, delta * 5);
    spin.current.rotation.y = rot.current;
    if (Math.abs(target - rot.current) > 1e-4) invalidate(); // still easing in
  });

  return (
    <group rotation={[0, 0, 0.41]}>{/* 23.4° axial tilt */}
      <mesh ref={spin}>
        <sphereGeometry args={[1, 96, 64]} />
        <meshStandardMaterial map={texture} roughness={1} metalness={0} />
      </mesh>
    </group>
  );
}

export default function NewsGlobeCanvas({ scrollRef }) {
  return (
    <Canvas
      className="news-globe-canvas"
      camera={{ fov: 30, position: [0, 0, 6.6] }}
      gl={{ antialias: false }}
      dpr={1}
      frameloop="demand"
    >
      <color attach="background" args={["#000000"]} />
      <ambientLight intensity={0.4} />
      <directionalLight position={[2.5, 1.2, 3]} intensity={2.6} />
      <Earth scrollRef={scrollRef} />
      <AsciiRenderer
        fgColor="#235d19"
        bgColor="transparent"
        resolution={RESOLUTION}
        characters=" .:-=+*#%@"
      />
    </Canvas>
  );
}
