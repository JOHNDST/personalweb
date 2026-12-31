import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { DitherImage } from "../../components/paper";
import { PxIcon } from "../../components/PxIcon";
import { cardImage, cardImageSmall } from "../../images/cards";
import "./card.css";

// A project as a collectible card: title between an award laurel and a
// category sigil, a 1-bit dithered plate (colour on hover), a short text,
// tags in parentheses and the card number. Every slot has a fixed
// height, so all cards are the same size.

const SIGILS = {
  park_design: "tree",
  garden_design: "flower",
  planting_design: "sprout",
  graphic_design: "pen",
  ecological_planning: "plan",
  conceptual_planning: "plan",
  architectural_design: "house",
  open_space_design: "bench",
  structure_design: "truss",
};

const tagsOf = (data) =>
  String(data.tag || "")
    .split(";")
    .map((t) => t.trim().replace(/^#/, ""))
    .filter(Boolean);

/** "A, B, C, D" -> "A, B +2" */
function shortAuthors(authors = "") {
  const names = authors
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
  return names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ");
}

const TILT_X = 8; // deg, at the top and bottom edges
const TILT_Y = 10; // deg, at the left and right edges
const EASE_MS = 60; // time constant of the follow; lower is snappier
const SIDE_REST = 4; // px, the card's thickness at rest (down-right)
const SIDE_MAX = 10; // px, at full tilt (away from the pointer)

/**
 * Pointer tilt, run on requestAnimationFrame. It only writes `transform`s
 * of elements that are their own compositor layers while the card is live
 * (`.is-live`, see card.css), so a frame repaints nothing: the GPU just
 * moves the layers. At rest every inline transform is cleared and the
 * layers are dropped again, so the card is drawn crisp, like the page.
 */
function useTilt(ref) {
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const body = el.querySelector(".pc__body");
    const slices = [...el.querySelectorAll(".pc__side i")];
    const cur = { x: 0, y: 0 };
    const tgt = { x: 0, y: 0 };
    let rect = null;
    let raf = 0;
    let last = 0;
    let live = false;

    const clear = () => {
      body.style.transform = "";
      slices.forEach((s) => (s.style.transform = ""));
      const art = el.querySelector(".pc__art");
      const band = el.querySelector(".pc__glint i");
      if (art) art.style.transform = "";
      if (band) band.style.transform = "";
      el.classList.remove("is-live");
    };

    const apply = () => {
      body.style.transform = `perspective(900px) rotateX(${(-cur.y * TILT_X).toFixed(3)}deg) rotateY(${(cur.x * TILT_Y).toFixed(3)}deg)`;
      // the side shows away from the pointer, deeper the further it tilts
      const m = Math.min(1, Math.hypot(cur.x, cur.y) * 1.4);
      const dx = SIDE_REST * (1 - m) - cur.x * SIDE_MAX * m;
      const dy = SIDE_REST * (1 - m) - cur.y * SIDE_MAX * m;
      // whole 2px steps, so the side stays a pixel staircase
      const step = (v) => Math.round(v / 2) * 2;
      slices.forEach((s, i) => {
        const f = (i + 1) / slices.length;
        s.style.transform = `translate(${step(dx * f)}px, ${step(dy * f)}px)`;
      });
      // the plate sits behind glass: it shifts against the tilt
      const art = el.querySelector(".pc__art");
      if (art) art.style.transform = `translate(${Math.round(-cur.x * 4)}px, ${Math.round(-cur.y * 4)}px)`;
      // the glint crosses the plate with the pointer
      const band = el.querySelector(".pc__glint i");
      if (band) band.style.transform = `translateX(${Math.round(((cur.x + cur.y) / 2) * band.offsetWidth * 0.3)}px)`;
    };

    const frame = (t) => {
      const dt = last ? Math.min(50, t - last) : 16;
      last = t;
      const k = 1 - Math.exp(-dt / EASE_MS);
      cur.x += (tgt.x - cur.x) * k;
      cur.y += (tgt.y - cur.y) * k;
      const done = Math.abs(tgt.x - cur.x) < 0.002 && Math.abs(tgt.y - cur.y) < 0.002;
      if (done) {
        cur.x = tgt.x;
        cur.y = tgt.y;
      }
      if (done && !live && !tgt.x && !tgt.y) {
        clear();
        raf = 0;
        last = 0;
        return;
      }
      apply();
      raf = done ? 0 : requestAnimationFrame(frame);
      if (!raf) last = 0;
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(frame);
    };

    const start = () => {
      live = true;
      el.classList.add("is-live");
      rect = el.getBoundingClientRect();
    };
    const move = (e) => {
      if (e.pointerType !== "mouse") return;
      if (!live) start();
      if (!rect) rect = el.getBoundingClientRect();
      tgt.x = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
      tgt.y = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
      kick();
    };
    const leave = () => {
      live = false;
      rect = null;
      tgt.x = 0;
      tgt.y = 0;
      kick();
    };
    const focus = () => {
      start();
      tgt.x = -0.4;
      tgt.y = -0.4;
      kick();
    };
    const scrolled = () => {
      rect = null;
    };

    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("focus", focus);
    el.addEventListener("blur", leave);
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("focus", focus);
      el.removeEventListener("blur", leave);
      window.removeEventListener("scroll", scrolled);
      clear();
    };
  }, [ref]);
}

/**
 * The dither's resolution for the plate: half its size plus the 4px it
 * may shift each way, so each dither pixel is exactly 2x2 CSS px.
 */
function usePlateGrid(ref) {
  const [grid, setGrid] = useState(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => {
      // a hidden plate measures 0: keep the last size rather than dither at 4x4
      if (!el.clientWidth || !el.clientHeight) return;
      const w = Math.ceil((el.clientWidth + 8) / 2);
      const h = Math.ceil((el.clientHeight + 8) / 2);
      setGrid((g) => (g && g.w === w && g.h === h ? g : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return grid;
}

export function ProjectCard({ data, number, total }) {
  const ref = useRef(null);
  const plate = useRef(null);
  useTilt(ref);
  const grid = usePlateGrid(plate);
  const tags = tagsOf(data);
  const award = data.award ? data.award.trim() : "";
  const sigil = SIGILS[tags[0]] || "plan";
  const internal = !!data.route;
  const Tag = internal ? Link : "a";
  const linkProps = internal ? { to: data.route } : { href: data.link, target: "_blank", rel: "noreferrer" };
  const pad = (n) => String(n).padStart(2, "0");

  return (
    <Tag
      ref={ref}
      className="pc pp-dither-host"
      {...linkProps}
      aria-label={`${data.title}, ${data.date}${award ? `. ${award}` : ""}`}
    >
      <span className="pc__body">
        <span className="pc__side" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
        <span className="pc__face">
          <span className="pc__head">
            {award && (
              <span className="pc__award">
                <PxIcon name="laurel" scale={2} />
                <span className="pc__award-tip">{award}</span>
              </span>
            )}
            <span className="pc__title">{data.title}</span>
            <span className="pc__sigil" title={tags.map((t) => t.replace(/_/g, " ")).join(", ")}>
              <PxIcon name={sigil} scale={2} />
            </span>
          </span>

          <span className="pc__plate" ref={plate}>
            {grid && (
              <span className="pc__art" style={{ width: grid.w * 2, height: grid.h * 2 }}>
                <DitherImage src={cardImage(data.img)} srcSmall={cardImageSmall(data.img)} alt="" width={grid.w} height={grid.h} mode="hover" tone="auto" paper="cream" lazy />
              </span>
            )}
            <span className="pc__glint" aria-hidden="true">
              <i />
            </span>
          </span>

          <span className="pc__desc">{data.description}</span>
          <span className="pc__authors" title={data.authors}>
            {shortAuthors(data.authors)}
          </span>
          <span className="pc__notes">
            {tags.length > 0 && `(${tags.map((t) => t.replace(/_/g, " ")).join(" · ")})`}
          </span>

          <span className="pc__foot">
            <span>{data.date}</span>
            <span className="pc__no">
              {pad(number)} / {pad(total)}
            </span>
          </span>
        </span>
      </span>
    </Tag>
  );
}
