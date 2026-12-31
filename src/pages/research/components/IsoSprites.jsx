import React, { useEffect, useMemo, useRef, useState } from "react";
import { BOARD, BOOK, BOOK_OPEN, PixBuf, boardTexture, bookTextures, renderBoard, renderBook } from "../lib/iso";
import { useReducedMotion } from "../lib/utils";

// Step toward a target a fixed amount per frame, at a sprite-like frame rate.
function useStepped(target, { step, frame = 55, reduced, onFrame }) {
  const value = useRef(null);
  useEffect(() => {
    if (value.current === null || reduced) {
      value.current = target;
      onFrame(target);
      return undefined;
    }
    let timer = 0;
    const tick = () => {
      const cur = value.current;
      const next = cur.map((v, i) => {
        const d = target[i] - v;
        return v + Math.sign(d) * Math.min(Math.abs(d), step[i]);
      });
      value.current = next;
      onFrame(next);
      if (next.some((v, i) => v !== target[i])) timer = window.setTimeout(tick, frame);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [target[0], target[1], reduced]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * A paper as a pixel-art journal standing on the shelf, its cover facing
 * the reader (the journal's initials and year), its pages showing at the
 * side. The cover peeks open on hover and swings open (in stepped frames)
 * onto a title page when the paper is picked.
 */
export function IsoBook({ journal, year, open = false, hover = false, scale = 2 }) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const tex = useMemo(() => bookTextures(journal, year), [journal, year]);
  const buf = useMemo(() => new PixBuf(BOOK.CW, BOOK.CH), []);
  const target = open ? [BOOK_OPEN, 0] : hover ? [16, 2] : [0, 0];

  useStepped(target, {
    step: [12, 1],
    reduced,
    onFrame: ([deg, lift]) => {
      const ctx = ref.current && ref.current.getContext("2d");
      if (!ctx) return;
      renderBook(buf, tex, deg, lift);
      buf.draw(ctx);
    },
  });

  return (
    <canvas
      ref={ref}
      width={BOOK.CW}
      height={BOOK.CH}
      className="rs-iso rs-iso--book"
      style={{ width: BOOK.CW * scale, height: BOOK.CH * scale }}
      aria-hidden="true"
    />
  );
}

/**
 * A design case as a presentation board: the project's picture in a small
 * colour palette, with a title block along the foot like a drawing sheet.
 * It lifts on hover and when picked.
 */
export function IsoBoard({ src, open = false, hover = false, scale = 2 }) {
  const ref = useRef(null);
  const reduced = useReducedMotion();
  const buf = useMemo(() => new PixBuf(BOARD.CW, BOARD.CH), []);
  const [pic, setPic] = useState(null);

  useEffect(() => {
    if (!src) return undefined;
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (!alive) return;
      try {
        setPic(boardTexture(img));
      } catch (e) {
        setPic(null);
      }
    };
    img.src = src;
    return () => {
      alive = false;
    };
  }, [src]);

  const target = open ? [3, 0] : hover ? [2, 0] : [0, 0];
  const lift = useRef(0);
  const paint = () => {
    const ctx = ref.current && ref.current.getContext("2d");
    if (!ctx) return;
    renderBoard(buf, pic, lift.current);
    buf.draw(ctx);
  };
  useStepped(target, {
    step: [1, 0],
    reduced,
    onFrame: ([l]) => {
      lift.current = l;
      paint();
    },
  });
  useEffect(paint, [pic]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <canvas
      ref={ref}
      width={BOARD.CW}
      height={BOARD.CH}
      className="rs-iso rs-iso--board"
      style={{ width: BOARD.CW * scale, height: BOARD.CH * scale }}
      aria-hidden="true"
    />
  );
}
