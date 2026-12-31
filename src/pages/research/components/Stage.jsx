import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { PixelRenderer } from "../lib/pixel";
import { hasWebGL, useInView } from "../lib/utils";
import { useInViewOnce } from "../lib/motion";
import { toneVars } from "../../../lib/pixelFrames";
import { useDeck } from "../lib/deck";

/**
 * Keeps a failing 3D view (no WebGL, a lost context) to its own screen:
 * without it the error would take the whole app down.
 */
export class CanvasBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Title bar shared by every panel on the page. */
export const PanelBar = ({ title, status }) => (
  <div className="rs-panel__bar">
    <span className="rs-panel__title">{title}</span>
    <span className="rs-panel__right">
      {status && <span className="rs-panel__status">{status}</span>}
      <span className="rs-panel__dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
    </span>
  </div>
);

/**
 * A dark CRT screen hosting one pixel-rendered R3F scene. The WebGL context
 * is created once the screen nears the viewport and rendering stops when it
 * scrolls away; the tube "powers on" the first time it is actually seen.
 * With `ahead` (a margin, e.g. "100% 0px"), the scene is built earlier,
 * while the browser is idle and the screen is still that far off, and draws
 * one frame then, so its shaders are ready by the time it is reached.
 * In the slide deck, screens one slide away are built ahead of time while
 * the page is still (so a slide change never waits on WebGL setup), only
 * the slide on screen animates, and every screen holds its last frame
 * while the deck moves, leaving the GPU to the transition.
 */
export function StageScreen({
  height = 420,
  hud,
  children,
  pixel,
  camera,
  background = "#07100a",
  className = "",
  onCreated,
  ahead,
}) {
  const screenRef = useRef(null);
  const near = useInView(screenRef, "240px");
  const soon = useInView(screenRef, ahead || "240px");
  const seen = useInViewOnce(screenRef, "0px 0px -10% 0px");
  const [mounted, setMounted] = useState(false);
  const [slot, setSlot] = useState(null);
  const deck = useDeck((s) => s.active);
  const deckIndex = useDeck((s) => s.index);
  const moving = useDeck((s) => s.moving);

  useLayoutEffect(() => {
    const host = screenRef.current && screenRef.current.closest("[data-deck-index]");
    setSlot(host ? Number(host.dataset.deckIndex) : null);
  }, []);

  const webgl = hasWebGL();
  const noWebGL = <div className="rs-stage__fallback">THIS VIEW NEEDS WEBGL</div>;
  const inDeck = deck && slot !== null;
  const here = inDeck && slot === deckIndex;
  const wanted = inDeck ? Math.abs(slot - deckIndex) <= 1 && !moving : near || soon;
  const live = inDeck ? here && !moving : near;

  useEffect(() => {
    if (!wanted || mounted) return undefined;
    if (inDeck ? here : near) {
      setMounted(true);
      return undefined;
    }
    // the neighbouring slide, or a screen still on its way: build it when the browser is idle
    if (window.requestIdleCallback) {
      const id = window.requestIdleCallback(() => setMounted(true), { timeout: 800 });
      return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(() => setMounted(true), 250);
    return () => window.clearTimeout(id);
  }, [wanted, mounted, inDeck, here]);

  return (
    <div
      className={`rs-stage__screen ${seen ? "is-on" : "is-off"} ${className}`}
      ref={screenRef}
      style={{ "--stage-h": typeof height === "number" ? `${height}px` : height }}
    >
      {/* The tube, not the observed screen, is what gets clipped: Chrome
          counts an element's own clip-path when it reports intersection. */}
      <div className="rs-stage__tube">
        {mounted && !webgl ? (
          noWebGL
        ) : mounted ? (
          <CanvasBoundary fallback={noWebGL}>
            <Canvas
              className="rs-stage__canvas"
              orthographic
              flat
              dpr={[1, 2]}
              frameloop={live ? "always" : inDeck || ahead ? "demand" : "never"}
              camera={{ position: [10, 10, 10], zoom: 40, near: 0.1, far: 60, ...camera }}
              gl={{ antialias: false, powerPreference: "high-performance" }}
              fallback={noWebGL}
              onCreated={onCreated}
            >
              <color attach="background" args={[background]} />
              <PixelRenderer {...pixel} />
              {children}
            </Canvas>
          </CanvasBoundary>
        ) : (
          <div className="rs-stage__boot" aria-hidden="true">
            BOOTING<span className="rs-caret">_</span>
          </div>
        )}
        <div className="rs-hud">{hud}</div>
      </div>
    </div>
  );
}

/** Panel chrome + screen + control strip. */
export function Stage({ title, status, controls, className = "", ...screen }) {
  return (
    <figure className={`rs-panel rs-stage ${className}`}>
      <PanelBar title={title} status={status} />
      <StageScreen {...screen} />
      {controls && <div className="rs-stage__controls">{controls}</div>}
    </figure>
  );
}

// ── small HUD / control primitives shared by the stages ─────────────────

export const HudStat = ({ label, value, tone }) => (
  <div className="rs-hud__stat">
    <span className="rs-hud__label">{label}</span>
    <span className="rs-hud__value" style={tone ? { color: tone } : undefined}>
      {value}
    </span>
  </div>
);

export const HudBar = ({ label, value, tone }) => (
  <div className="rs-hud__barrow">
    <span className="rs-hud__label">{label}</span>
    <span className="rs-hud__bar" aria-hidden="true">
      <span className="rs-hud__bar-fill" style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: tone }} />
    </span>
    <span className="rs-hud__value" style={{ color: tone }}>
      {Math.round(value)}%
    </span>
  </div>
);

// Stage buttons wear a small notched frame in their own tone (filled
// while active), drawn on the control bar's colour.
const BAR = "#0e1c14";
const DIM = "#7ea88a";

export const PixelButton = ({ active, tone, children, className = "", ...rest }) => (
  <button
    type="button"
    className={`rs-pbtn${active ? " is-on" : ""} ${className}`}
    style={{
      ...(tone ? { "--tone": tone } : null),
      ...toneVars(
        active
          ? { line: tone || DIM, fill: tone || "#7dff9a", shadow: "#000000" }
          : { line: tone || DIM, fill: BAR, shadow: "#000000", hover: { line: tone || "#cfeed6" } }
      ),
    }}
    aria-pressed={active === undefined ? undefined : !!active}
    {...rest}
  >
    {children}
  </button>
);

export const PixelSlider = ({ label, value, min = 0, max = 100, step = 1, onChange, suffix = "", format, tone }) => (
  <label className="rs-slider" style={tone ? { "--tone": tone } : undefined}>
    <span className="rs-slider__label">{label}</span>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{ "--pct": `${((value - min) / (max - min)) * 100}%` }}
    />
    <span className="rs-slider__value">{format ? format(value) : `${value}${suffix}`}</span>
  </label>
);
