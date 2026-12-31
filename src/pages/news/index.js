// src/pages/news/index.jsx
"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "./style.css";
import { NewsGlobe } from "../../components/NewsGlobe";
import { PxIcon } from "../../components/PxIcon";
import { AsciiTitle } from "../research/components/AsciiTitle";
import { DecodeText, useInViewOnce } from "../research/lib/motion";
import { LIGHT_TITLE } from "../../components/paper";

const TITLE_LINES = ["NEWS & UPDATES"];

// Categories, each with its pixel icon (components/PxIcon). Reviews are the
// routine monthly log; the others are the highlights, drawn as cards.
const CATEGORIES = [
  { kind: "review", label: "REVIEW", icon: "check" },
  { kind: "paper", label: "PUBLICATION", icon: "doc" },
  { kind: "talk", label: "TALK", icon: "talk" },
  { kind: "award", label: "AWARD", icon: "star" },
  { kind: "tool", label: "TOOL", icon: "code" },
  { kind: "milestone", label: "MILESTONE", icon: "flag" },
  { kind: "update", label: "UPDATE", icon: "arrow-ne" },
];

const BY_KIND = CATEGORIES.reduce((acc, c) => ({ ...acc, [c.kind]: c }), {});

function classify(text) {
  const t = text.toLowerCase();
  if (/peer review/.test(t)) return BY_KIND.review;
  if (/(paper|our paper).*(accepted|published)|papers? got accepted/.test(t))
    return BY_KIND.paper;
  if (/present(ed|ing)|poster session|conference|workshop|annual meeting/.test(t))
    return BY_KIND.talk;
  if (/award|won|funding|selected|fellow|grant/.test(t)) return BY_KIND.award;
  if (/developed|launched|released|built/.test(t)) return BY_KIND.tool;
  if (/started|joined|began/.test(t)) return BY_KIND.milestone;
  return BY_KIND.update;
}

function parseYears(md) {
  const src = (md || "").replace(/\r\n/g, "\n");
  const h1Matches = [...src.matchAll(/^#\s+(.+?)\s*$/gm)];
  if (h1Matches.length === 0) return [{ title: "", items: parseItems(src) }];
  const sections = [];
  for (let i = 0; i < h1Matches.length; i++) {
    const title = h1Matches[i][1].trim();
    const start = h1Matches[i].index + h1Matches[i][0].length;
    const end = i + 1 < h1Matches.length ? h1Matches[i + 1].index : src.length;
    sections.push({ title, items: parseItems(src.slice(start, end).trim()) });
  }
  return sections;
}

function parseItems(sectionText) {
  const items = [];
  const re =
    /-\s*`?(\d{4}-\d{2}-\d{2})`?\s*\n([\s\S]*?)(?=(?:\n-\s*`?\d{4}-\d{2}-\d{2}`?\s*\n)|(?:\n#\s+)|$)/g;
  let m;
  while ((m = re.exec(sectionText)) !== null) {
    items.push({ date: m[1], bodyMd: (m[2] || "").trim() });
  }
  items.sort((a, b) => b.date.localeCompare(a.date));
  return items;
}

// Emoji shortcodes in news.md become pixel icons: the system emoji font
// would break the pixel type. A shortcode with no icon stays as written.
const EMOJI = { tada: "auto", sparkles: "auto", star: "star", trophy: "star", warning: "close" };
const MARK = /([a-z_]+)/;
const markEmoji = (md) => md.replace(/:([a-z_]+):/g, (all, name) => (EMOJI[name] ? `${name}` : all));

/** Puts the icons in for the marks markEmoji left in the text. */
function withIcons(children) {
  return React.Children.map(children, (child) => {
    if (typeof child !== "string" || !MARK.test(child)) return child;
    return child.split(new RegExp(MARK.source, "g")).map((part, i) =>
      i % 2 ? <PxIcon key={i} name={EMOJI[part]} className="news-emoji" label={part} /> : part
    );
  });
}

const MD_COMPONENTS = {
  p: ({ node, children, ...rest }) => <p {...rest}>{withIcons(children)}</p>,
  strong: ({ node, children, ...rest }) => <strong {...rest}>{withIcons(children)}</strong>,
  em: ({ node, children, ...rest }) => <em {...rest}>{withIcons(children)}</em>,
  li: ({ node, children, ...rest }) => <li {...rest}>{withIcons(children)}</li>,
  a: ({ node, children, ...rest }) => <a {...rest}>{withIcons(children)}</a>,
};

/**
 * A year's chapter heading: the year, one square per entry in its
 * category's colour (they step in when the band scrolls into view), the
 * count, and a scale rule that draws itself in.
 */
function YearBand({ year, entries }) {
  const ref = useRef(null);
  const seen = useInViewOnce(ref);
  const count = entries.length;
  return (
    <div ref={ref} className={`news-year${seen ? " is-in" : ""}`}>
      <div className="news-year-band">
        <span className="news-year-num">{year || "····"}</span>
        <span className="news-year-mix" aria-hidden="true">
          {[...entries].reverse().map(({ it }, k) => (
            <i key={k} className={`news-tone--${it.cat.kind}`} style={{ "--k": k }} />
          ))}
        </span>
        <span className="news-year-count">
          {count} {count === 1 ? "entry" : "entries"}
        </span>
      </div>
      <span className="news-year-rule px-rule" aria-hidden="true" />
    </div>
  );
}

/**
 * One entry. It slides in (four held frames, like the site's other pixel
 * motion) the first time it comes on screen.
 */
function NewsItem({ item, index, isFocus, isLatest, registerRef }) {
  const cat = item.cat;
  const ref = useRef(null);
  const seen = useInViewOnce(ref, "-60px");
  const kind = cat.kind === "review" ? "log" : "hi";
  // a review entry's badge says how many: "finished **6** peer reviews"
  const reviews = cat.kind === "review" ? Number((item.bodyMd.match(/finished\s+\**(\d+)\**\s+peer review/i) || [])[1]) : 0;
  const label = reviews ? `${reviews} REVIEW${reviews === 1 ? "" : "S"}` : cat.label;
  return (
    <li
      ref={(el) => {
        ref.current = el;
        registerRef(index, el);
      }}
      data-idx={index}
      data-kind={cat.kind}
      className={`news-item news-item--${kind} news-tone--${cat.kind}${isFocus ? " is-focus" : ""}${
        isLatest ? " is-latest" : ""
      }${seen ? " is-in" : ""}`}
    >
      {isLatest && (
        <div className="news-titlebar">
          <span className="news-titlebar-name">LATEST.LOG</span>
          <span className="news-titlebar-right">
            <span className="news-rec" aria-hidden="true" />
            <span className="news-titlebar-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
          </span>
        </div>
      )}

      <div className="news-item-inner">
        <header className="news-item-header">
          <time className="news-date">{item.date}</time>
          <span className="news-badge">
            <PxIcon name={cat.icon} className="news-badge-icon" />
            {label}
          </span>
        </header>
        <div className="news-body">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={MD_COMPONENTS}>
            {markEmoji(item.bodyMd)}
          </ReactMarkdown>
        </div>
      </div>
    </li>
  );
}

export default function NewsPage() {
  const [md, setMd] = useState("");
  const [focusIndex, setFocusIndex] = useState(0);
  const [filter, setFilter] = useState("all");
  const itemRefs = useRef(new Map());

  useEffect(() => {
    const base =
      (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.BASE_URL) ||
      process.env.PUBLIC_URL ||
      "/";
    fetch(`${base.replace(/\/+$/, "")}/news.md`)
      .then((r) => r.text())
      .then(setMd)
      .catch(() =>
        setMd("# 1970\n- `1970-01-01`\nFailed to load :warning:\nCheck that /public/news.md exists.")
      );
  }, []);

  const sections = useMemo(() => parseYears(md), [md]);

  // Flatten all items (already sorted DESC within each section), then re-sort
  // globally by date descending so the wheel reflects true chronology.
  const allItems = useMemo(() => {
    const flat = [];
    for (const sec of sections) {
      for (const it of sec.items) {
        flat.push({ ...it, year: sec.title, cat: classify(it.bodyMd) });
      }
    }
    flat.sort((a, b) => b.date.localeCompare(a.date));
    return flat;
  }, [sections]);

  // Category tallies drive the filter strip; only non-empty kinds are shown.
  const tallies = useMemo(() => {
    const counts = new Map();
    for (const it of allItems) counts.set(it.cat.kind, (counts.get(it.cat.kind) || 0) + 1);
    return CATEGORIES.filter((c) => counts.has(c.kind)).map((c) => ({
      ...c,
      count: counts.get(c.kind),
    }));
  }, [allItems]);

  const visibleItems = useMemo(
    () => (filter === "all" ? allItems : allItems.filter((it) => it.cat.kind === filter)),
    [allItems, filter]
  );

  // Consecutive runs of the same year become one group. The global index is
  // carried along so focus tracking stays flat.
  const groups = useMemo(() => {
    const out = [];
    visibleItems.forEach((it, i) => {
      const last = out[out.length - 1];
      if (!last || last.year !== it.year) out.push({ year: it.year, entries: [{ it, i }] });
      else last.entries.push({ it, i });
    });
    return out;
  }, [visibleItems]);

  useEffect(() => {
    setFocusIndex(0);
  }, [filter]);

  const registerRef = (idx, el) => {
    if (el) itemRefs.current.set(idx, el);
    else itemRefs.current.delete(idx);
  };

  // Track which item is closest to the viewport center; that's the "focus".
  useEffect(() => {
    if (visibleItems.length === 0) return;
    let ticking = false;
    const compute = () => {
      const center = window.innerHeight / 2;
      let bestIdx = 0;
      let bestDist = Infinity;
      itemRefs.current.forEach((el, idx) => {
        const rect = el.getBoundingClientRect();
        const mid = rect.top + rect.height / 2;
        const d = Math.abs(mid - center);
        if (d < bestDist) { bestDist = d; bestIdx = idx; }
      });
      setFocusIndex(bestIdx);
      ticking = false;
    };
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(compute);
    };
    compute();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [visibleItems]);

  const progress =
    visibleItems.length > 1 ? focusIndex / (visibleItems.length - 1) : visibleItems.length ? 1 : 0;

  const span =
    allItems.length > 0
      ? `${allItems[allItems.length - 1].date.slice(0, 4)}–${allItems[0].date.slice(0, 4)}`
      : "—";

  return (
    <div className="news-page">
      <NewsGlobe items={visibleItems} focusIndex={focusIndex} />

      <div className="news-content pp-clear">
        <header className="news-header">
          <div className="news-header-tick">
            <DecodeText
              className="news-header-tick-label"
              text={`JOURNAL · ${allItems.length || "—"} ENTRIES · ${span}`}
              start="mount"
            />
          </div>
          <h1 className="news-title">
            <span className="news-sr">News &amp; Updates</span>
            <AsciiTitle lines={TITLE_LINES} accent="NEWS" palette={LIGHT_TITLE} />
          </h1>
          <p className="news-subtitle">
            Scroll to spin the globe — research, talks, papers, peer review, awards.
          </p>

          <div className="news-legend" role="group" aria-label="Filter entries by category">
            <button
              type="button"
              className={`news-chip news-tone--all${filter === "all" ? " is-on" : ""}`}
              aria-pressed={filter === "all"}
              onClick={() => setFilter("all")}
            >
              ALL<span className="news-chip-count">{allItems.length}</span>
            </button>
            {tallies.map((c) => (
              <button
                key={c.kind}
                type="button"
                className={`news-chip news-tone--${c.kind}${filter === c.kind ? " is-on" : ""}`}
                aria-pressed={filter === c.kind}
                onClick={() => setFilter(filter === c.kind ? "all" : c.kind)}
              >
                <PxIcon name={c.icon} className="news-chip-icon" />
                {c.label}
                <span className="news-chip-count">{c.count}</span>
              </button>
            ))}
          </div>
          <span className="news-header-rule px-rule px-rule--draw" aria-hidden="true" />
        </header>

        {allItems.length === 0 ? (
          <p className="news-loading">LOADING JOURNAL<span className="news-caret">_</span></p>
        ) : (
          <div className="news-stream" style={{ "--news-progress": progress }}>
            {groups.map((g, gi) => (
              <section className="news-group" key={`${g.year}-${gi}`}>
                <YearBand year={g.year} entries={g.entries} />

                <ol className="news-list">
                  {g.entries.map(({ it, i }) => (
                    <NewsItem
                      key={`${it.date}-${i}`}
                      item={it}
                      index={i}
                      isFocus={i === focusIndex}
                      isLatest={i === 0}
                      registerRef={registerRef}
                    />
                  ))}
                </ol>
              </section>
            ))}

            <p className="news-eof">[ EOF ]</p>
          </div>
        )}
      </div>
    </div>
  );
}
