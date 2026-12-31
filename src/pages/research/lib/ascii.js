import {
  CanvasTexture,
  Color,
  LinearFilter,
  NearestFilter,
  ShaderMaterial,
  Vector2,
  WebGLRenderTarget,
} from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

// Glyph ramps, sparse to dense. One row per ink class: neutral ink,
// vegetation, water, warm accent, rain. All plain ASCII so the pixel mono
// face has every character.
export const RAMPS = [
  " .:-=+*#%@",
  " .,:;*oO&@",
  " .,-~~=~=W",
  " .:-=+*#%@",
  " |||||||||",
];

/**
 * Draws the ramps into a texture atlas, one glyph per cell, in the site's
 * half-width pixel font. Alpha is thresholded so the glyphs stay crisp.
 */
export function buildGlyphAtlas(cellW, cellH, font = "PixelMono") {
  const levels = RAMPS[0].length;
  const c = document.createElement("canvas");
  c.width = cellW * levels;
  c.height = cellH * RAMPS.length;
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = "#fff";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.font = `${cellH}px "${font}", monospace`;
  RAMPS.forEach((ramp, r) => {
    [...ramp].forEach((ch, i) => {
      ctx.fillText(ch, i * cellW + cellW / 2, r * cellH + cellH / 2 + 1);
    });
  });
  const img = ctx.getImageData(0, 0, c.width, c.height);
  for (let i = 3; i < img.data.length; i += 4) img.data[i] = img.data[i] > 110 ? 255 : 0;
  ctx.putImageData(img, 0, 0);
  const tex = new CanvasTexture(c);
  tex.magFilter = NearestFilter;
  tex.minFilter = NearestFilter;
  tex.generateMipmaps = false;
  return { texture: tex, levels, ramps: RAMPS.length };
}

/**
 * Renders the scene at a quarter resolution, then draws it as ASCII on
 * paper: every cell samples the scene once, picks an ink by hue and a glyph
 * by how dark the surface is (shade = dense, like pen hatching). Inside the
 * lens around the pointer it shows the plain pixel render instead.
 */
export class AsciiPass {
  constructor() {
    this.target = new WebGLRenderTarget(1, 1, { minFilter: LinearFilter, magFilter: LinearFilter });
    this.lensTarget = null;
    this.material = new ShaderMaterial({
      uniforms: {
        tScene: { value: this.target.texture },
        tGlyphs: { value: null },
        uRes: { value: new Vector2(1, 1) },
        uCell: { value: new Vector2(8, 16) },
        uLevels: { value: 10 },
        uRamps: { value: 5 },
        // Dark "screen" defaults: bright surfaces print dense.
        uPaper: { value: new Color("#050a07") },
        uInk0: { value: new Color("#8fc49c") },
        uInk1: { value: new Color("#4ad34a") },
        uInk2: { value: new Color("#60a5fa") },
        uInk3: { value: new Color("#ff8a5c") },
        uInk4: { value: new Color("#5fd3ff") },
        uRing: { value: new Color("#7dff9a") },
        uScreen: { value: 1 },
        uMouse: { value: new Vector2(-9999, -9999) },
        uLens: { value: 0 },
        uFade: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tScene;
        uniform sampler2D tGlyphs;
        uniform vec2 uRes;
        uniform vec2 uCell;
        uniform float uLevels;
        uniform float uRamps;
        uniform vec3 uPaper;
        uniform vec3 uInk0;
        uniform vec3 uInk1;
        uniform vec3 uInk2;
        uniform vec3 uInk3;
        uniform vec3 uInk4;
        uniform vec3 uRing;
        uniform float uScreen;
        uniform vec2 uMouse;
        uniform float uLens;
        uniform float uFade;
        varying vec2 vUv;

        vec3 rgb2hsv(vec3 c) {
          vec4 K = vec4(0.0, -1.0 / 3.0, 2.0 / 3.0, -1.0);
          vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
          vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
          float d = q.x - min(q.w, q.y);
          float e = 1.0e-10;
          return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x);
        }

        void main() {
          vec2 frag = vUv * uRes;
          float d = distance(frag, uMouse);
          if (uLens > 1.0 && d < uLens) {
            vec2 b = (floor(frag / 4.0) + 0.5) * 4.0 / uRes;
            vec4 p = texture2D(tScene, b);
            vec3 pc = linearToOutputTexel(vec4(p.rgb, 1.0)).rgb;
            vec3 col = mix(uPaper, pc, p.a);
            col = mix(col, uRing, step(uLens - 3.0, d));
            gl_FragColor = vec4(col, 1.0);
            return;
          }

          vec2 cell = floor(frag / uCell);
          vec4 sc = texture2D(tScene, (cell + 0.5) * uCell / uRes);
          if (sc.a < 0.05) {
            gl_FragColor = vec4(uPaper, 1.0);
            return;
          }
          vec3 srgb = linearToOutputTexel(vec4(sc.rgb / max(sc.a, 0.001), 1.0)).rgb;
          vec3 hsv = rgb2hsv(srgb);
          float ramp = 0.0;
          vec3 ink = uInk0;
          if (hsv.y > 0.3 && hsv.z > 0.1) {
            if (hsv.x > 0.17 && hsv.x < 0.45) { ramp = 1.0; ink = uInk1; }
            else if (hsv.x >= 0.45 && hsv.x < 0.535) { ramp = 4.0; ink = uInk4; }
            else if (hsv.x >= 0.535 && hsv.x < 0.75) { ramp = 2.0; ink = uInk2; }
            else { ramp = 3.0; ink = uInk3; }
          }
          float lum = dot(srgb, vec3(0.299, 0.587, 0.114));
          // Paper: shade prints dense, like pen hatching. Screen: light
          // prints dense and bright, like a terminal.
          float dens = uScreen > 0.5
            ? clamp(pow(lum, 1.3) * 1.15, 0.0, 1.0)
            : clamp(pow(1.0 - lum, 1.25) * 1.35, 0.0, 1.0);
          dens = max(dens, 0.13) * sc.a;
          if (uScreen > 0.5) ink *= 0.45 + 0.75 * lum;
          float level = floor(dens * (uLevels - 1.0) + 0.5);
          vec2 inCell = fract(frag / uCell);
          vec2 guv = vec2((level + inCell.x) / uLevels, 1.0 - (ramp + 1.0 - inCell.y) / uRamps);
          float m = texture2D(tGlyphs, guv).a;
          gl_FragColor = vec4(mix(uPaper, ink, m * uFade), 1.0);
        }
      `,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setAtlas(atlas) {
    this.material.uniforms.tGlyphs.value = atlas.texture;
    this.material.uniforms.uLevels.value = atlas.levels;
    this.material.uniforms.uRamps.value = atlas.ramps;
  }

  setSize(w, h, cellW, cellH) {
    this.material.uniforms.uRes.value.set(w, h);
    this.material.uniforms.uCell.value.set(cellW, cellH);
    this.target.setSize(Math.max(1, Math.ceil(w / 4)), Math.max(1, Math.ceil(h / 4)));
  }

  render(gl, scene, camera) {
    const prevAlpha = gl.getClearAlpha();
    gl.setClearAlpha(0);
    gl.setRenderTarget(this.target);
    gl.clear();
    gl.render(scene, camera);
    gl.setRenderTarget(null);
    gl.setClearAlpha(prevAlpha);
    this.quad.render(gl);
  }

  dispose() {
    this.target.dispose();
    this.material.dispose();
    this.quad.dispose();
  }
}
