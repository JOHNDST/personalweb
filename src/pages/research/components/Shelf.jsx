import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { parseCitation } from "../lib/journals";
import { DecodeText } from "../lib/motion";
import { IsoBoard, IsoBook } from "./IsoSprites";
import { PxIcon } from "../../../components/PxIcon";
import { cardImageSmall } from "../../../images/cards";

const ME = "Yuxiang Dong";

const Authors = ({ text }) => {
  const parts = text.split(ME);
  return (
    <>
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          {p}
          {i < parts.length - 1 && <strong className="rs-me">{ME}</strong>}
        </React.Fragment>
      ))}
    </>
  );
};

/**
 * The abstract (or a design case's description) as a sheet laid over the
 * text column, so opening it never changes the slide's height.
 */
const Sheet = ({ kicker, children, onClose }) => (
  <div
    className="rs-shelf__sheet"
    role="region"
    aria-label={kicker}
    onKeyDown={(e) => {
      if (e.key === "Escape") onClose();
    }}
  >
    <div className="rs-shelf__sheet-bar">
      <span className="rs-label">{kicker}</span>
      {/* It only ever opens from its own button, so taking focus is expected. */}
      <button type="button" className="rs-chip" onClick={onClose} autoFocus>
        <PxIcon name="close" /> Close
      </button>
    </div>
    <div className="rs-shelf__sheet-body" tabIndex={0}>
      {children}
    </div>
  </div>
);

function PaperDetail({ item, open, onToggle }) {
  const { pub, code } = item;
  const { journal, year, rest } = parseCitation(pub.date);
  const hasAbstract = !!(pub.abstract && pub.abstract.trim());
  return (
    <>
      <p className="rs-label rs-kick rs-shelf__kicker">
        <DecodeText key={code} text={`${code} · ${journal} · ${year}`} start="mount" />
      </p>
      <h3 className="rs-shelf__title">{pub.title}</h3>
      <p className="rs-shelf__meta">
        <Authors text={pub.authors} />
      </p>
      <p className="rs-shelf__meta">
        <em>{journal}</em>, {year}
        {rest ? `, ${rest}` : ""}
      </p>
      <div className="rs-shelf__actions">
        {hasAbstract && (
          <button type="button" className="rs-chip" aria-expanded={open} onClick={onToggle}>
            <PxIcon name="doc" /> Abstract
          </button>
        )}
        {pub.link && (
          <a className="rs-chip rs-chip--solid" href={pub.link} target="_blank" rel="noopener noreferrer">
            Read full paper <PxIcon name="arrow-ne" />
          </a>
        )}
      </div>
      {open && hasAbstract && (
        <Sheet kicker={`ABSTRACT · ${code}`} onClose={onToggle}>
          {pub.abstract}
        </Sheet>
      )}
    </>
  );
}

function DesignDetail({ item, open, onToggle }) {
  const { project, code } = item;
  const award = project.award ? project.award.trim() : "";
  return (
    <>
      <p className="rs-label rs-kick rs-shelf__kicker">
        <DecodeText key={code} text={`${code} · DESIGN CASE · ${project.date}`} start="mount" />
      </p>
      <h3 className="rs-shelf__title">{project.title}</h3>
      <p className="rs-shelf__meta">
        <Authors text={project.authors} />
      </p>
      {award && (
        <p className="rs-shelf__meta rs-shelf__award">
          <PxIcon name="star" className="rs-shelf__award-icon" />
          {award}
        </p>
      )}
      <div className="rs-shelf__actions">
        <button type="button" className="rs-chip" aria-expanded={open} onClick={onToggle}>
          <PxIcon name="doc" /> Details
        </button>
        {project.route && (
          <Link className="rs-chip rs-chip--solid" to={project.route}>
            View project <PxIcon name="arrow-r" />
          </Link>
        )}
      </div>
      {open && (
        <Sheet kicker={`DETAILS · ${code}`} onClose={onToggle}>
          {project.description}
        </Sheet>
      )}
    </>
  );
}

/**
 * Papers (as journals) and design cases (as presentation boards), pixel
 * sprites standing on a shelf. Picking one opens it (the book's cover
 * swings open) and shows its record below; `compact` puts a single item's
 * sprite beside its record.
 */
export function Shelf({ items, label, compact = false }) {
  const [sel, setSel] = useState(0);
  const [hover, setHover] = useState(-1);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [sel]);
  const item = items[sel];
  if (!item) return null;
  const toggle = () => setOpen((v) => !v);

  return (
    <div className={`rs-shelf${compact ? " rs-shelf--compact" : ""}`}>
      {label && <p className="rs-label rs-kick rs-shelf__label">{label}</p>}
      <div className="rs-shelf__row" role="tablist" aria-label={label || "Publications"}>
        {items.map((it, i) => {
          const { journal, year } = it.kind === "paper" ? parseCitation(it.pub.date) : {};
          const name = it.kind === "paper" ? `${it.code}: ${it.pub.title}` : `${it.code}: ${it.project.title}`;
          return (
            <button
              key={it.code}
              type="button"
              role="tab"
              aria-selected={sel === i}
              aria-label={name}
              className={`rs-shelf__item rs-shelf__item--${it.kind === "paper" ? "book" : "frame"}${sel === i ? " is-on" : ""}`}
              onClick={() => setSel(i)}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(-1)}
            >
              {it.kind === "paper" ? (
                <IsoBook journal={journal} year={year} open={sel === i} hover={hover === i} scale={2} />
              ) : (
                <IsoBoard src={cardImageSmall(it.project.img)} open={sel === i} hover={hover === i} scale={2} />
              )}
              <span className="rs-shelf__code">{it.code}</span>
            </button>
          );
        })}
      </div>
      <div className="rs-shelf__detail" role="tabpanel">
        {item.kind === "paper" ? (
          <PaperDetail item={item} open={open} onToggle={toggle} />
        ) : (
          <DesignDetail item={item} open={open} onToggle={toggle} />
        )}
      </div>
    </div>
  );
}
