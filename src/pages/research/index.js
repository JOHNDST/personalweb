import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Helmet, HelmetProvider } from "react-helmet-async";
import { Link } from "react-router-dom";
import { meta, researchdata, dataportfolio } from "../../content_option";
import { HeroLandscape } from "./components/HeroLandscape";
import { OptimizationLab } from "./components/OptimizationLab";
import { GsiPlanner } from "./components/GsiPlanner";
import { GiPlanner } from "./components/GiPlanner";
import { RoadPlanner } from "./components/RoadPlanner";
import { ParetoExplorer } from "./components/ParetoExplorer";
import { SlideHead } from "./components/SlideHead";
import { PanelBar } from "./components/Stage";
import { CityGame } from "../../app/pages";
import { Shelf } from "./components/Shelf";
import { AsciiField } from "./components/AsciiField";
import { AsciiTitle } from "./components/AsciiTitle";
import { DecodeText, Sparkle, Sticker, useScrollVar } from "./lib/motion";
import { PxIcon } from "../../components/PxIcon";
import { deckGoTo, useDeck, useSlideDeck } from "./lib/deck";
import { useMedia } from "./lib/utils";
import "./style.css";

// Papers are looked up by a fragment of their DOI / publisher link, which
// stays stable when a title's capitalisation is corrected. Each carries a
// "file record" code: P-xx for papers, D-xx for design cases.
const paper = (key, code) => {
  const pub = researchdata.find((p) => p.link && p.link.includes(key));
  return pub ? { kind: "paper", code, pub } : null;
};
const design = (route, code) => {
  const project = dataportfolio.find((p) => p.route === route);
  return project ? { kind: "design", code, project } : null;
};
const shelf = (...items) => items.filter(Boolean);

const SECTIONS = [
  { id: "sandbox", n: "00", label: "Try it" },
  { id: "method", n: "01", label: "Optimization" },
  { id: "theme-1", n: "02", label: "Stormwater" },
  { id: "theme-2", n: "03", label: "Green infrastructure" },
  { id: "theme-3", n: "04", label: "Road networks" },
  { id: "humans", n: "05", label: "Decision making" },
];

// Wide and tall enough for one theme per screen: the page becomes a deck of
// slides (see lib/deck.js). Keep in step with the matching block in
// style.css. Smaller windows scroll natively.
const DECK_QUERY = "(min-width: 900px) and (min-height: 500px)";

const goToSection = (id) => (e) => {
  e.preventDefault();
  if (deckGoTo(id)) return;
  const el = document.getElementById(id);
  if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
};

function SectionIndex() {
  const [seen, setSeen] = useState(null);
  const deck = useDeck((s) => s.active);
  const deckId = useDeck((s) => s.id);
  useEffect(() => {
    if (deck) return undefined;
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) setSeen(e.target.id === "rs-top" ? null : e.target.id);
        }),
      { rootMargin: "-45% 0px -50% 0px" }
    );
    ["rs-top", ...SECTIONS.map((s) => s.id)].forEach((id) => {
      const el = document.getElementById(id);
      if (el) io.observe(el);
    });
    return () => io.disconnect();
  }, [deck]);
  // In the deck the footer stop still belongs to the last section.
  const active = deck ? (deckId === "rs-top" ? null : deckId === "rs-eof" ? "humans" : deckId) : seen;
  return (
    <nav className={`rs-index${active ? " is-live" : ""}`} aria-label="Sections on this page">
      {SECTIONS.map((s) => (
        <a key={s.id} href={`#${s.id}`} className={active === s.id ? "is-on" : ""} onClick={goToSection(s.id)}>
          <span className="rs-index__n">{s.n}</span>
          <span className="rs-index__l">{s.label}</span>
        </a>
      ))}
    </nav>
  );
}

// Thin phosphor bar across the top edge, filling with page progress: by
// slide in the deck, by scroll position otherwise.
function ScrollProgress() {
  const bar = useRef(null);
  const deck = useDeck((s) => s.active);
  const index = useDeck((s) => s.index);
  const count = useDeck((s) => s.count);
  useEffect(() => {
    if (deck) {
      if (bar.current) bar.current.style.transform = `scaleX(${count > 1 ? index / (count - 1) : 0})`;
      return undefined;
    }
    let raf = 0;
    const update = () => {
      raf = 0;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (bar.current) bar.current.style.transform = `scaleX(${max > 0 ? window.scrollY / max : 0})`;
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [deck, index, count]);
  return (
    <div className="rs-progress" aria-hidden="true">
      <span ref={bar} />
    </div>
  );
}

/** One theme per screen; `index` is its place in the deck. */
const Slide = ({ id, index, children }) => (
  <section className="rs-slide" id={id} data-deck-index={index}>
    <div className="rs-slide__inner">{children}</div>
  </section>
);

const HERO_LINES = ["DESIGNING", "WITH EVIDENCE"];

function Hero() {
  const ref = useRef(null);
  const [readout, setReadout] = useState(null);
  const [gi, setGi] = useState(null);
  const onReadout = useCallback((r) => setReadout(r), []);
  const onGrow = useCallback((n) => setGi(n), []);
  useScrollVar(ref);

  return (
    <section className="rs-slide rs-hero" id="rs-top" data-deck-index={0} ref={ref}>
      <HeroLandscape onReadout={onReadout} onGrow={onGrow} />
      <div className="rs-hero__content">
        <p className="rs-label rs-kick rs-hero__kicker">
          <DecodeText text="RESEARCH · SPATIAL DECISION SUPPORT" start="mount" delay={120} />
        </p>
        <h1 className="rs-hero__title">
          <span className="rs-sr">Designing with evidence</span>
          <AsciiTitle lines={HERO_LINES} accent="EVIDENCE" />
        </h1>
        <DecodeText
          as="p"
          className="rs-hero__sub"
          text="Decision support in landscape and urban planning"
          start="mount"
          delay={760}
          duration={900}
          hover={false}
        />
        <p className="rs-hero__lead">
          We move beyond intuition. By combining data science, optimization algorithms, and landscape architecture, we
          build tools that help designers and communities make better, more transparent decisions for our shared
          environment.
        </p>
        <div className="rs-hero__cta">
          <Link to="/publications" className="rs-btn rs-btn--solid">
            View full publication list <PxIcon name="arrow-r" />
          </Link>
          <a href="#sandbox" className="rs-btn" onClick={goToSection("sandbox")}>
            Try the sandbox <PxIcon name="caret-d" />
          </a>
        </div>
        <Sticker className="rs-hero__sticker" delay={1050}>
          6 LIVE MODELS
        </Sticker>
      </div>
      <Sparkle className="rs-hero__spark rs-hero__spark--a" size={4} />
      <Sparkle className="rs-hero__spark rs-hero__spark--b" size={3} delay={900} />
      <div className="rs-hero__hud" aria-hidden="true">
        <span className="rs-hero__hud-k">ASCII RENDER · HOVER TO LIFT THE ASCII LAYER</span>
        <span className="rs-hero__hud-v">
          {readout
            ? `CELL ${String(readout.x).padStart(2, "0")},${String(readout.z).padStart(2, "0")} · ELEV ${readout.elev.toFixed(1)} · ${readout.use}`
            : `40 × 40 VOXEL SITE${gi ? ` · ${gi} GREEN INFRASTRUCTURE CELLS` : ""}`}
        </span>
      </div>
      <a className="rs-hero__scroll" href="#sandbox" onClick={goToSection("sandbox")} aria-label="Next slide">
        SCROLL
        <i />
      </a>
    </section>
  );
}

// what the tree game's window shows while its code is on the way
const GameSlot = () => (
  <figure className="rs-panel rs-stage">
    <PanelBar title="Why our decisions matter? · Example of tree decisions" />
    <div className="rs-stage__screen is-on" style={{ "--stage-h": "var(--slide-stage-h, 420px)" }}>
      <div className="rs-stage__tube">
        <div className="rs-stage__boot" aria-hidden="true">
          BOOTING<span className="rs-caret">_</span>
        </div>
      </div>
    </div>
    <div className="rs-stage__controls" />
  </figure>
);

export function Research() {
  const page = useRef(null);
  const deckRef = useRef(null);
  const deck = useMedia(DECK_QUERY);
  useSlideDeck(page, deckRef, deck);

  return (
    <HelmetProvider>
      <div className={`rs-page${deck ? " is-deck" : ""}`} ref={page}>
        <Helmet>
          <meta charSet="utf-8" />
          <title>Research | {meta.title}</title>
          <meta name="description" content={meta.description} />
        </Helmet>

        <AsciiField />
        <ScrollProgress />
        <SectionIndex />

        <div className="rs-deck" ref={deckRef}>
          <Hero />

          {/* ── 00 · sandbox ─────────────────────────────────────────────── */}
          <Slide id="sandbox" index={1}>
            <SlideHead
              index="00"
              kicker="TRY IT · SANDBOX"
              title="Why our decisions matter"
              lines={["WHY OUR DECISIONS", "MATTER"]}
              accent="MATTER"
              tags={["CITY DISTRICT", "$200 BUDGET"]}
              meta="PLANT · GROW · COMPARE"
            />
            <div className="rs-slide__grid rs-slide__grid--wide">
              <div className="rs-slide__stage">
                <Suspense fallback={<GameSlot />}>
                  <CityGame theme="dark" />
                </Suspense>
              </div>
              <div className="rs-slide__text">
                <p className="rs-slide__desc">
                  A tree changes more than its own spot. Plant some in this district, watch them grow, then switch on
                  the heat, water and access layers to see one decision spread through the streets around it.
                </p>
                <p className="rs-note">
                  <span>CONTROLS</span>
                  Click a sidewalk, plaza, parking space or yard to plant a tree ($20 of a $200 budget); click a tree to
                  remove it. Drag the view, or use the arrows below it, to turn the district.
                </p>
              </div>
            </div>
          </Slide>

          {/* ── 01 · method ──────────────────────────────────────────────── */}
          <Slide id="method" index={2}>
            <SlideHead
              index="01"
              kicker="METHOD"
              title="From guessing to optimization"
              lines={["FROM GUESSING", "TO OPTIMIZATION"]}
              accent="OPTIMIZATION"
              aside={
                <p className="rs-slide__desc">
                  Green infrastructure has to cut flooding, stay affordable and be fair, all at once. Instead of a few
                  guessed scenarios, optimization searches thousands of plans for the{" "}
                  <span className="rs-mark">Pareto front</span>: plans that no other plan beats on every objective.
                </p>
              }
            />
            <div className="rs-slide__grid rs-slide__grid--method">
              <div className="rs-slide__stage">
                <OptimizationLab />
              </div>
            </div>
          </Slide>

          {/* ── 02 · theme 1 ─────────────────────────────────────────────── */}
          <Slide id="theme-1" index={3}>
            <SlideHead
              index="02"
              kicker="THEME 01 · STORMWATER"
              title="Green stormwater infrastructure optimization"
              lines={["GREEN STORMWATER", "INFRASTRUCTURE OPTIMIZATION"]}
              accent="STORMWATER"
              tags={["3 PAPERS", "1 DESIGN CASE", "LIVE DEMO"]}
              meta="GSI · LID · SUDS · WSUD · SWMM"
            />
            <div className="rs-slide__grid">
              <div className="rs-slide__stage">
                <GsiPlanner />
              </div>
              <div className="rs-slide__text">
                <p className="rs-slide__desc">
                  Green stormwater infrastructure (GSI), also known as LID, SUDS or WSUD, manages runoff at its source
                  with bioretention cells, rain gardens, permeable paving, green roofs and swales. This theme decides
                  where, how large and which types of GSI to build, pairing SWMM simulation with optimization to find
                  cost-effective, flood-resilient layouts.
                </p>
                <Shelf
                  label="PUBLICATIONS · THE TOOL APPLIED IN D-01"
                  items={shelf(
                    paper("2073-4441/14/19/2986", "P-02"),
                    paper("j.1000-1522.20210313", "P-03"),
                    paper("fjyl.2020.12.0092", "P-04"),
                    design("/p/proj1_nanyang", "D-01")
                  )}
                />
              </div>
            </div>
          </Slide>

          {/* ── 03 · theme 2 ─────────────────────────────────────────────── */}
          <Slide id="theme-2" index={4}>
            <SlideHead
              index="03"
              kicker="THEME 02 · MULTIFUNCTIONALITY"
              title="Green infrastructure optimization"
              lines={["GREEN INFRASTRUCTURE", "OPTIMIZATION"]}
              accent="GREEN"
              tags={["3 PAPERS", "LIVE DEMO"]}
              meta="INVEST · SWAT · ECOSYSTEM SERVICES"
            />
            <div className="rs-slide__grid">
              <div className="rs-slide__stage">
                <GiPlanner />
              </div>
              <div className="rs-slide__text">
                <p className="rs-slide__desc">
                  Green infrastructure (GI) is the natural and semi-natural network that provides many ecosystem
                  services: habitat, water purification, carbon storage and recreation. This theme resolves the
                  trade-offs between them, linking process models such as InVEST and SWAT with multi-objective
                  optimization to find spatial patterns that balance ecological benefit, land-use constraints and cost.
                </p>
                <Shelf
                  label="PUBLICATIONS"
                  items={shelf(
                    paper("envsoft.2025.106758", "P-05"),
                    paper("S0264837724004186", "P-06"),
                    paper("S0169204624001907", "P-07")
                  )}
                />
              </div>
            </div>
          </Slide>

          {/* ── 04 · theme 3 ─────────────────────────────────────────────── */}
          <Slide id="theme-3" index={5}>
            <SlideHead
              index="04"
              kicker="THEME 03 · NETWORKS"
              title="Road network optimization with ecology"
              lines={["ROAD NETWORK OPTIMIZATION", "WITH ECOLOGY"]}
              accent="ECOLOGY"
              tags={["1 PAPER", "LIVE DEMO"]}
              meta="NETWORK ANALYSIS · HABITAT QUALITY"
            />
            <div className="rs-slide__grid">
              <div className="rs-slide__stage">
                <RoadPlanner />
              </div>
              <div className="rs-slide__text">
                <p className="rs-slide__desc">
                  Roads improve mobility but shape land use and fragment habitat. This theme treats the city as one
                  system and designs road networks that balance traffic efficiency with ecological protection, coupling
                  network analysis with spatial ecological models to find layouts that cut fragmentation without losing
                  efficiency.
                </p>
                <Shelf compact label="PUBLICATION" items={shelf(paper("S0301479725037818", "P-08"))} />
              </div>
            </div>
          </Slide>

          {/* ── 05 · humans ──────────────────────────────────────────────── */}
          <Slide id="humans" index={6}>
            <SlideHead
              index="05"
              kicker="DECISION MAKING"
              title="Where are humans in this decision-making process?"
              lines={["WHERE ARE HUMANS IN THIS", "DECISION-MAKING PROCESS?"]}
              accent="HUMANS"
              tags={["PARETO FRONT", "1 DESIGN CASE"]}
              meta="TRADE-OFFS · STAKEHOLDERS · JUDGMENT"
            />
            <div className="rs-slide__grid">
              <div className="rs-slide__stage">
                <ParetoExplorer />
              </div>
              <div className="rs-slide__text">
                <p className="rs-slide__desc">
                  Optimization supports designers; it does not replace them. Models show what is efficient, but
                  choosing, adapting and building a plan rests on human judgment, shared values and negotiation.
                </p>
                <p className="rs-slide__desc">
                  Moving along the trade-off curve lets stakeholders see what each option gives up and discuss what
                  matters most. In the demo, a plan off the front is never worth choosing: another plan is both cheaper
                  and safer. Delivery needs people too, as our design case shows: strong solutions still depend on
                  communication, trust and community alignment.
                </p>
                <Shelf compact label="DESIGN CASE" items={shelf(design("/p/proj3_fangsheng", "D-02"))} />
              </div>
            </div>
          </Slide>

          <footer className="rs-eof" id="rs-eof" data-deck-index={7}>
            <div className="rs-eof__inner">
              <Sparkle size={3} />
              <DecodeText as="p" className="rs-label" text="[ EOF ] · END OF RESEARCH LOG" />
              <Link to="/publications" className="rs-btn rs-btn--solid">
                View full publication list <PxIcon name="arrow-r" />
              </Link>
            </div>
          </footer>
        </div>
      </div>
    </HelmetProvider>
  );
}
