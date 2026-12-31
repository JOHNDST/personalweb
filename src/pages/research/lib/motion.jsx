import React, { useCallback, useEffect, useRef, useState } from "react";
import { clamp, useReducedMotion } from "./utils";

/** Becomes true the first time the element scrolls into view. */
export function useInViewOnce(ref, rootMargin = "0px 0px -12% 0px") {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return undefined;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return undefined;
    }
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, rootMargin, seen]);
  return seen;
}

/**
 * Writes the element's progress through the viewport to a CSS variable,
 * 0 as its top enters from below and 1 as its bottom leaves at the top, so
 * CSS can drive parallax off it. Only listens while the element is visible.
 */
export function useScrollVar(ref, name = "--p") {
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let raf = 0;
    let visible = false;
    const update = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const vh = window.innerHeight || 1;
      el.style.setProperty(name, clamp((vh - r.top) / (vh + r.height), 0, 1).toFixed(4));
    };
    const onScroll = () => {
      if (visible && !raf) raf = requestAnimationFrame(update);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) onScroll();
    });
    io.observe(el);
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [ref, name]);
}

const GLYPHS = "#%&@$*+=-:;!?<>/\\|[]{}01";
const KEEP = /[\s·.,'’"\-–—:/()?!&]/;
const randomGlyph = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];

function scramble(text, resolved) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    out += resolved[i] || KEEP.test(ch) ? ch : randomGlyph();
  }
  return out;
}

/**
 * Text that decodes from random glyphs into itself when it scrolls into
 * view (and again on hover). The real text sits underneath for layout and
 * screen readers, so the scramble never reflows the line.
 */
export function DecodeText({
  text,
  as: Tag = "span",
  className = "",
  duration = 650,
  delay = 0,
  hover = true,
  start = "view", // "view" | "mount" | "manual"
  play = false,
}) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const seen = useInViewOnce(ref);
  const [live, setLive] = useState(null);
  const raf = useRef(0);
  const timer = useRef(0);

  const run = useCallback(
    (ms = duration) => {
      if (reduced) return;
      cancelAnimationFrame(raf.current);
      const n = text.length;
      // Mostly left to right, with jitter, like a terminal settling.
      const at = Array.from({ length: n }, (_, i) => (i / Math.max(1, n)) * ms * 0.6 + Math.random() * ms * 0.4);
      const resolved = new Array(n).fill(false);
      const t0 = performance.now();
      let last = 0;
      const tick = (now) => {
        const t = now - t0;
        let done = true;
        for (let i = 0; i < n; i++) {
          if (!resolved[i] && t >= at[i]) resolved[i] = true;
          if (!resolved[i]) done = false;
        }
        if (done) {
          setLive(null);
          return;
        }
        if (now - last > 45) {
          last = now;
          setLive(scramble(text, resolved));
        }
        raf.current = requestAnimationFrame(tick);
      };
      setLive(scramble(text, resolved));
      raf.current = requestAnimationFrame(tick);
    },
    [text, duration, reduced]
  );

  useEffect(() => {
    const go = (start === "view" && seen) || start === "mount" || (start === "manual" && play);
    if (!go) return undefined;
    timer.current = window.setTimeout(() => run(), delay);
    return () => window.clearTimeout(timer.current);
  }, [seen, start, play, delay, run]);

  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      window.clearTimeout(timer.current);
    },
    []
  );

  // Before its first run, show the scrambled state so the reveal reads.
  const waiting = !reduced && ((start === "view" && !seen) || (start === "manual" && !play));
  const shown = live ?? (waiting ? scramble(text, []) : null);

  return (
    <Tag
      ref={ref}
      className={`rs-decode ${className}`}
      onMouseEnter={hover ? () => run(Math.min(420, duration)) : undefined}
    >
      <span className={`rs-decode__text${shown ? " is-hidden" : ""}`}>{text}</span>
      {shown && (
        <span className="rs-decode__live" aria-hidden="true">
          {shown}
        </span>
      )}
    </Tag>
  );
}

/**
 * A pixel sticker: upright text on a stepped parallelogram badge (all
 * edges axis-aligned, so it stays crisp) over a hard offset shadow. Snaps
 * in on whole-pixel steps and decodes; `back` slants it the other way.
 */
export function Sticker({ children, delay = 0, tone, back = false, className = "" }) {
  const ref = useRef(null);
  const seen = useInViewOnce(ref);
  const text = typeof children === "string" ? children : String(children);
  return (
    <span
      ref={ref}
      className={`rs-sticker${seen ? " is-in" : ""}${back ? " rs-sticker--back" : ""} ${className}`}
      style={{ "--delay": `${delay}ms`, ...(tone ? { "--tone": tone } : null) }}
    >
      <span className="rs-sticker__face">
        <DecodeText text={text} start="manual" play={seen} delay={delay + 120} duration={420} />
      </span>
    </span>
  );
}

// 7x7 pixel four-point star.
const STAR = ["...#...", "...#...", "..###..", "#######", "..###..", "...#...", "...#..."];

/** Pixel-art four-point star that twinkles on its own clock. */
export function Sparkle({ size = 3, delay = 0, className = "", style }) {
  return (
    <svg
      className={`rs-sparkle ${className}`}
      width={7 * size}
      height={7 * size}
      viewBox="0 0 7 7"
      shapeRendering="crispEdges"
      aria-hidden="true"
      style={{ animationDelay: `${delay}ms`, ...style }}
    >
      {STAR.flatMap((row, y) =>
        [...row].map((c, x) => (c === "#" ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" /> : null))
      )}
    </svg>
  );
}
