import React, { useEffect, useRef } from "react";

/**
 * Site-wide cursor trail: the pointer lights small crosses on a grid of
 * `tileSize` cells as it moves, and each fades out `transition.duration`
 * seconds after `delay` once the pointer has left its cell.
 *
 * Drawn on one fixed canvas by a requestAnimationFrame loop that runs only
 * while some cross is still visible, with no React state per move (the
 * previous version re-rendered the app several times per mouse move).
 * Touch devices get no trail, as before.
 */
export default function PixelTrail({
  tileSize = 50,
  delay = 1,
  transition = { duration: 0.5 },
  trailColor = "#FFFFFF",
  style,
}) {
  const canvasRef = useRef(null);
  const duration = Math.max(0.001, typeof transition.duration === "number" ? transition.duration : 0.5);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || navigator.maxTouchPoints) return undefined;
    const ctx = canvas.getContext("2d");
    let cols = 0;
    let dpr = 1;

    const resize = () => {
      dpr = window.devicePixelRatio || 1;
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      cols = Math.ceil(w / tileSize);
      lit.clear();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };

    // cell index -> time its fade starts (Infinity while the pointer is in it)
    const lit = new Map();
    let prev = null; // last cell { x, y }
    let raf = 0;

    const cross = (index, alpha) => {
      const x = (index % cols) * tileSize + tileSize / 2;
      const y = Math.floor(index / cols) * tileSize + tileSize / 2;
      const arm = tileSize * 0.2;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(x, y - arm);
      ctx.lineTo(x, y + arm);
      ctx.moveTo(x - arm, y);
      ctx.lineTo(x + arm, y);
      ctx.stroke();
    };

    const draw = () => {
      raf = 0;
      const now = performance.now();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.strokeStyle = trailColor;
      ctx.lineWidth = Math.max(1, tileSize * 0.05);
      ctx.lineCap = "butt";
      lit.forEach((fadeAt, index) => {
        const t = (now - fadeAt) / (duration * 1000);
        if (t >= 1) {
          lit.delete(index);
          return;
        }
        cross(index, t <= 0 ? 1 : 1 - t);
      });
      ctx.globalAlpha = 1;
      if (lit.size) raf = requestAnimationFrame(draw);
    };
    const wake = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };

    const release = (index, now) => {
      if (lit.get(index) === Infinity) lit.set(index, now + delay * 1000);
    };

    // every cell on the straight line between two cells (Bresenham)
    const line = (x0, y0, x1, y1, visit) => {
      const dx = Math.abs(x1 - x0);
      const dy = Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1;
      const sy = y0 < y1 ? 1 : -1;
      let err = dx - dy;
      for (let i = 0; i < 500; i++) {
        visit(x0, y0);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 > -dy) {
          err -= dy;
          x0 += sx;
        }
        if (e2 < dx) {
          err += dx;
          y0 += sy;
        }
      }
    };

    const onMove = (e) => {
      if (e.pointerType && e.pointerType !== "mouse") return;
      const x = Math.floor(e.clientX / tileSize);
      const y = Math.floor(e.clientY / tileSize);
      if (x < 0 || y < 0 || x >= cols) return;
      if (prev && prev.x === x && prev.y === y) return;
      const now = performance.now();
      const here = y * cols + x;
      if (prev) {
        // cells passed over light up and start fading straight away
        line(prev.x, prev.y, x, y, (cx, cy) => {
          const i = cy * cols + cx;
          if (i !== here) lit.set(i, now + delay * 1000);
        });
      }
      lit.set(here, Infinity);
      prev = { x, y };
      wake();
    };

    const onLeave = (e) => {
      if (e.relatedTarget) return;
      const now = performance.now();
      lit.forEach((_, i) => release(i, now));
      prev = null;
      wake();
    };

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerout", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerout", onLeave);
    };
  }, [tileSize, delay, duration, trailColor]);

  return (
    <div
      style={{
        ...style,
        position: "fixed",
        top: 0,
        left: 0,
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        pointerEvents: "none",
        zIndex: 9999,
      }}
    >
      <canvas ref={canvasRef} style={{ position: "absolute", top: 0, left: 0 }} />
    </div>
  );
}
