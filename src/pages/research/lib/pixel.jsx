import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  DepthTexture,
  HalfFloatType,
  MeshNormalMaterial,
  NearestFilter,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { clamp, damp } from "./utils";

// Layer 0: ordinary geometry. Rendered, outlined, clickable.
// FX_LAYER: rendered but kept out of the edge pass and the raycaster, so
//   particles, glows and translucent overlays don't grow outlines or eat
//   clicks.
// HIT_LAYER: never rendered; oversized invisible targets for thin things
//   like road segments that would otherwise be hard to click.
export const FX_LAYER = 1;
export const HIT_LAYER = 2;

/**
 * Low-resolution render with pixel-art outlines, adapted from three's
 * RenderPixelatedPass. On top of its depth/normal edge detection it can add
 * an ordered (Bayer) dither, posterisation and a vignette, all at the
 * low-res pixel grid. The page uses it flat: posterised, undithered.
 */
export class PixelPass {
  constructor() {
    const opts = { minFilter: NearestFilter, magFilter: NearestFilter, type: HalfFloatType };
    this.beauty = new WebGLRenderTarget(1, 1, opts);
    this.beauty.depthTexture = new DepthTexture(1, 1);
    this.normal = new WebGLRenderTarget(1, 1, opts);
    this.normalMaterial = new MeshNormalMaterial();
    this.pixelSize = 3;
    this.size = new Vector2(1, 1);
    this.material = new ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        tNormal: { value: null },
        resolution: { value: new Vector4(1, 1, 1, 1) },
        normalEdgeStrength: { value: 0.35 },
        depthEdgeStrength: { value: 0.5 },
        levels: { value: 14 },
        dither: { value: 1 },
        vignette: { value: 0.55 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform sampler2D tNormal;
        uniform vec4 resolution;
        uniform float normalEdgeStrength;
        uniform float depthEdgeStrength;
        uniform float levels;
        uniform float dither;
        uniform float vignette;
        varying vec2 vUv;

        float getDepth(int x, int y) {
          return texture2D(tDepth, vUv + vec2(x, y) * resolution.zw).r;
        }
        vec3 getNormal(int x, int y) {
          return texture2D(tNormal, vUv + vec2(x, y) * resolution.zw).rgb * 2.0 - 1.0;
        }
        float depthEdgeIndicator(float depth) {
          float diff = 0.0;
          diff += clamp(getDepth(1, 0) - depth, 0.0, 1.0);
          diff += clamp(getDepth(-1, 0) - depth, 0.0, 1.0);
          diff += clamp(getDepth(0, 1) - depth, 0.0, 1.0);
          diff += clamp(getDepth(0, -1) - depth, 0.0, 1.0);
          return floor(smoothstep(0.01, 0.02, diff) * 2.0) / 2.0;
        }
        float neighborNormalEdgeIndicator(int x, int y, float depth, vec3 normal) {
          float depthDiff = getDepth(x, y) - depth;
          vec3 neighborNormal = getNormal(x, y);
          float normalDiff = dot(normal - neighborNormal, vec3(1.0));
          float normalIndicator = clamp(smoothstep(-0.01, 0.01, normalDiff), 0.0, 1.0);
          float depthIndicator = clamp(sign(depthDiff * 0.25 + 0.0025), 0.0, 1.0);
          return (1.0 - dot(normal, neighborNormal)) * depthIndicator * normalIndicator;
        }
        float normalEdgeIndicator(float depth, vec3 normal) {
          float indicator = 0.0;
          indicator += neighborNormalEdgeIndicator(0, -1, depth, normal);
          indicator += neighborNormalEdgeIndicator(0, 1, depth, normal);
          indicator += neighborNormalEdgeIndicator(-1, 0, depth, normal);
          indicator += neighborNormalEdgeIndicator(1, 0, depth, normal);
          return step(0.1, indicator);
        }
        // Recursive 4x4 Bayer threshold in [0, 1).
        float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
        float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }

        void main() {
          vec4 texel = texture2D(tDiffuse, vUv);
          float depth = getDepth(0, 0);
          vec3 normal = getNormal(0, 0);
          float dei = depthEdgeStrength > 0.0 ? depthEdgeIndicator(depth) : 0.0;
          float nei = normalEdgeStrength > 0.0 ? normalEdgeIndicator(depth, normal) : 0.0;
          float strength = dei > 0.0
            ? (1.0 - depthEdgeStrength * dei)
            : (1.0 + normalEdgeStrength * nei);
          vec3 c = linearToOutputTexel(vec4(texel.rgb * strength, 1.0)).rgb;

          vec2 q = vUv - 0.5;
          float v = smoothstep(0.18, 0.62, dot(q, q) * 1.9);
          c *= 1.0 - vignette * v;

          vec2 cell = floor(vUv * resolution.xy);
          float d = (bayer4(cell) - 0.5) * dither;
          vec3 q2 = floor(c * levels + 0.5 + d) / levels;
          // Empty background keeps its exact clear colour, so the screen
          // matches the flat panel colours around it.
          c = depth > 0.99999 ? c : q2;
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setParams({ normalEdge, depthEdge, levels, dither, vignette }) {
    const u = this.material.uniforms;
    if (normalEdge !== undefined) u.normalEdgeStrength.value = normalEdge;
    if (depthEdge !== undefined) u.depthEdgeStrength.value = depthEdge;
    if (levels !== undefined) u.levels.value = levels;
    if (dither !== undefined) u.dither.value = dither;
    if (vignette !== undefined) u.vignette.value = vignette;
  }

  setPixelSize(px) {
    this.pixelSize = Math.max(1, px);
    this.setSize(this.size.x, this.size.y);
  }

  setSize(w, h) {
    this.size.set(w, h);
    const x = Math.max(1, Math.floor(w / this.pixelSize));
    const y = Math.max(1, Math.floor(h / this.pixelSize));
    this.beauty.setSize(x, y);
    this.normal.setSize(x, y);
    this.material.uniforms.resolution.value.set(x, y, 1 / x, 1 / y);
  }

  render(gl, scene, camera) {
    const u = this.material.uniforms;
    gl.setRenderTarget(this.beauty);
    gl.render(scene, camera);

    const mask = camera.layers.mask;
    camera.layers.disable(FX_LAYER);
    scene.overrideMaterial = this.normalMaterial;
    gl.setRenderTarget(this.normal);
    gl.render(scene, camera);
    scene.overrideMaterial = null;
    camera.layers.mask = mask;

    u.tDiffuse.value = this.beauty.texture;
    u.tDepth.value = this.beauty.depthTexture;
    u.tNormal.value = this.normal.texture;
    gl.setRenderTarget(null);
    this.quad.render(gl);
  }

  dispose() {
    this.beauty.dispose();
    this.normal.dispose();
    this.normalMaterial.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}

/** Takes over R3F's render loop and draws the scene through a PixelPass. */
export function PixelRenderer({
  pixelSize = 3,
  normalEdge = 0.4,
  depthEdge = 0.55,
  levels = 32,
  dither = 0, // flat faces: no ordered-dither texture
  vignette = 0, // flat: no darkened corners
}) {
  const { gl, scene, camera, size, raycaster } = useThree();
  const pass = useMemo(() => new PixelPass(), []);

  useEffect(() => () => pass.dispose(), [pass]);

  useEffect(() => {
    camera.layers.enable(FX_LAYER);
    raycaster.layers.enable(HIT_LAYER);
  }, [camera, raycaster]);

  useEffect(() => {
    const dpr = gl.getPixelRatio();
    pass.pixelSize = Math.max(1, Math.round(pixelSize * dpr));
    pass.setSize(Math.round(size.width * dpr), Math.round(size.height * dpr));
  }, [pass, gl, size.width, size.height, pixelSize]);

  useEffect(() => {
    pass.setParams({ normalEdge, depthEdge, levels, dither, vignette });
  }, [pass, normalEdge, depthEdge, levels, dither, vignette]);

  useFrame(() => pass.render(gl, scene, camera), 1);
  return null;
}

const UP = new Vector3(0, 1, 0);

/**
 * Spherical camera that sways on its own, leans toward the pointer while it
 * hovers the canvas, and can be dragged with a mouse. Touch never rotates,
 * so a swipe over a stage keeps scrolling the page. For orthographic
 * cameras it also fits the zoom so `bounds` fills the canvas.
 */
export function CameraRig({
  target = [0, 0, 0],
  distance = 30,
  azimuth = Math.PI / 4,
  elevation = 0.62,
  bounds = null, // [minX, minY, minZ, maxX, maxY, maxZ]
  padding = 1.12,
  sway = 0.07,
  swaySpeed = 0.22,
  spin = 0,
  parallax = 0.14,
  drag = true,
  dragLimit = 1.2,
  reduced = false,
  zoomScale = 1,
  narrowZoom = 0.86, // extra zoom-out on phone-width canvases, for labels
}) {
  const { camera, size, gl } = useThree();
  const s = useRef({
    hover: false, px: 0, py: 0, parX: 0, parY: 0,
    dragAz: 0, dragEl: 0, dragging: false, lastX: 0, lastY: 0, spinA: 0,
  }).current;
  const tgt = useMemo(() => new Vector3(...target), [target[0], target[1], target[2]]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = gl.domElement;
    const onEnter = () => { s.hover = true; };
    const onLeave = () => { s.hover = false; };
    const onMove = (e) => {
      const r = el.getBoundingClientRect();
      s.px = ((e.clientX - r.left) / r.width) * 2 - 1;
      s.py = ((e.clientY - r.top) / r.height) * 2 - 1;
      if (s.dragging) {
        s.dragAz = clamp(s.dragAz - (e.clientX - s.lastX) * 0.008, -dragLimit, dragLimit);
        s.dragEl = clamp(s.dragEl + (e.clientY - s.lastY) * 0.005, -0.45, 0.45);
        s.lastX = e.clientX;
        s.lastY = e.clientY;
      }
    };
    const onDown = (e) => {
      if (!drag || e.pointerType !== "mouse" || e.button !== 0) return;
      s.dragging = true;
      s.lastX = e.clientX;
      s.lastY = e.clientY;
    };
    const onUp = () => { s.dragging = false; };
    el.addEventListener("pointerenter", onEnter);
    el.addEventListener("pointerleave", onLeave);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointerup", onUp);
    return () => {
      el.removeEventListener("pointerenter", onEnter);
      el.removeEventListener("pointerleave", onLeave);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
    };
  }, [gl, drag, dragLimit, s]);

  // Fit the orthographic zoom to the bounds as seen from the resting angle.
  useEffect(() => {
    if (!camera.isOrthographicCamera || !bounds) return;
    const dir = new Vector3(
      Math.cos(elevation) * Math.sin(azimuth),
      Math.sin(elevation),
      Math.cos(elevation) * Math.cos(azimuth)
    );
    const forward = dir.clone().negate().normalize();
    const right = new Vector3().crossVectors(forward, UP).normalize();
    const up = new Vector3().crossVectors(right, forward).normalize();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const p = new Vector3();
    for (let i = 0; i < 8; i++) {
      p.set(
        i & 1 ? bounds[3] : bounds[0],
        i & 2 ? bounds[4] : bounds[1],
        i & 4 ? bounds[5] : bounds[2]
      ).sub(tgt);
      const x = p.dot(right);
      const y = p.dot(up);
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    const w = (maxX - minX) * padding;
    const h = (maxY - minY) * padding;
    const narrow = size.width < 520 ? narrowZoom : 1;
    camera.zoom = Math.min(size.width / w, size.height / h) * zoomScale * narrow;
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height, bounds, padding, azimuth, elevation, tgt, zoomScale, narrowZoom]);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    s.parX = damp(s.parX, s.hover && !s.dragging ? s.px : 0, 3, dt);
    s.parY = damp(s.parY, s.hover && !s.dragging ? s.py : 0, 3, dt);
    if (!reduced) s.spinA += spin * dt;
    const swayA = reduced ? 0 : Math.sin(t * swaySpeed) * sway;
    const az = azimuth + swayA + s.spinA + s.dragAz + s.parX * parallax;
    const el = clamp(elevation + s.dragEl + s.parY * parallax * 0.45, 0.12, 1.4);
    camera.position.set(
      tgt.x + distance * Math.cos(el) * Math.sin(az),
      tgt.y + distance * Math.sin(el),
      tgt.z + distance * Math.cos(el) * Math.cos(az)
    );
    camera.lookAt(tgt);
  });

  return null;
}

/** Clicks that end a drag shouldn't count. R3F reports the travel in px. */
export const isRealClick = (e) => (e.delta ?? 0) < 6;
