import React, { Suspense, useRef } from "react";
import "./style.css";
import { Helmet, HelmetProvider } from "react-helmet-async";
import { Container, Row, Col } from "react-bootstrap";
import {
  dataabout,
  meta,
} from "../../content_option";
import profilePic from "../../images/headshot-800.jpg";
import { CityGame } from "../../app/pages";
import { ReviewBars } from "./ReviewBars";
import { DitherImage, PanelBar, PaperHeader, Reveal, SectionHead } from "../../components/paper";
import { useInViewOnce } from "../research/lib/motion";

const reviewData = {
  journals: [
    "City and Environment Interactions",
    "Ecological Indicators",
    "Ecosystem Services",
    "Journal of Hydrology: Regional Studies",
    "Environmental Modelling & Software",
    "Environmental Challenges",
    "Frontiers of Architectural Research",
    "Land Use Policy",
    "Landscape and Urban Planning",
    "Resources, Environment and Sustainability",
    "Urban Forestry & Urban Greening",
    "Journal of Arid Environments",
    "Journal of Environmental Management",
    "Geoscience Letters",
    "Environmental Management",
    "Humanities and Social Sciences Communications",
    "Scientific Reports",
    "Discover Applied Sciences",
    "Agroforestry Systems",
    "Journal of Infrastructure Preservation and Resilience",
    "Discover Computing",
    "Discover Cities",
    "Journal of Asian Architecture and Building Engineering",
    "Habitat International",
    "Computers, Environment and Urban Systems",
    "Environmental Development",
  ],
  completed: [
    4, 12, 2, 1, 2, 5, 1, 3, 2, 1, 1, 2, 8, 1, 2, 2, 3, 1, 1, 1, 1, 3, 2, 1, 1, 1,
  ],
};

// Sort the data by descending order of completed reviews
const sortedIndices = reviewData.completed
  .map((value, index) => ({ value, index }))
  .sort((a, b) => a.value - b.value)
  .map(item => item.index);

const sortedJournals = sortedIndices.map(index => reviewData.journals[index]);
const sortedCompleted = sortedIndices.map(index => reviewData.completed[index]);

const totalReviews = reviewData.completed.reduce((a, b) => a + b, 0);
const totalJournals = reviewData.journals.length;
const topJournal = sortedJournals[sortedJournals.length - 1];
const topCount = sortedCompleted[sortedCompleted.length - 1];

// Below Bootstrap's lg breakpoint the chart shares a full-width column with
// the article, so the desktop label allowance leaves no room for the bars.
const useIsNarrow = (bp = 991.98) => {
  const [narrow, setNarrow] = React.useState(false);
  React.useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${bp}px)`);
    const sync = () => setNarrow(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [bp]);
  return narrow;
};

// The reviews chart (ReviewBars): plain elements, so it costs the page no
// chart library; its bars grow once it is seen.
const GAME_TITLE = "Why our decisions matter? · Example of tree decisions";
const GAME_H = "440px";

// The tree game window as it stands before its 3D view has loaded (the
// panel bar written out: importing the stage's own would bring three.js
// into this page's bundle).
const GameSlot = () => (
  <div className="cg cg--light">
    <figure className="rs-panel rs-stage">
      <div className="rs-panel__bar">
        <span className="rs-panel__title">{GAME_TITLE}</span>
        <span className="rs-panel__right">
          <span className="rs-panel__dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </span>
      </div>
      <div className="rs-stage__screen is-on" style={{ "--stage-h": GAME_H }}>
        <div className="rs-stage__tube">
          <div className="rs-stage__boot" aria-hidden="true">
            LOADING<span className="rs-caret">_</span>
          </div>
        </div>
      </div>
      <div className="rs-stage__controls" />
    </figure>
  </div>
);

// runs `fn` when the browser is next idle; returns the cancel
function whenIdle(fn, timeout) {
  if (window.requestIdleCallback) {
    const id = window.requestIdleCallback(fn, { timeout });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(fn, 600);
  return () => window.clearTimeout(id);
}

/**
 * The tree game (three.js) is fetched once the page has settled, and built
 * while the browser is idle (its window within four screens, which on this
 * page is nearly always), so it is ready by the time it is reached and
 * never holds up the rest of the page; its empty frame keeps its place
 * until then.
 */
function GameWindow() {
  const ref = useRef(null);
  const soon = useInViewOnce(ref, "400% 0px 400% 0px");
  const [build, setBuild] = React.useState(false);
  React.useEffect(() => whenIdle(() => CityGame.preload(), 3000), []);
  React.useEffect(() => (soon && !build ? whenIdle(() => setBuild(true), 1500) : undefined), [soon, build]);
  return (
    <div ref={ref}>
      {build ? (
        <Suspense fallback={<GameSlot />}>
          <CityGame theme="light" title={GAME_TITLE} height={GAME_H} />
        </Suspense>
      ) : (
        <GameSlot />
      )}
    </div>
  );
}

function ReviewChart({ narrow }) {
  const ref = useRef(null);
  const seen = useInViewOnce(ref, "0px 0px -15% 0px");
  const height = narrow ? 720 : 760; // 26 journals at 16px
  return (
    <div ref={ref} className="about-chart" style={{ height }}>
      <ReviewBars labels={sortedJournals} values={sortedCompleted} grown={seen} narrow={narrow} height={height} />
    </div>
  );
}

export const About = () => {
  const narrow = useIsNarrow();
  return (
    <HelmetProvider>
      <div className="pp about-page">
        <Helmet>
          <meta charSet="utf-8" />
          <title> About | {meta.title}</title>
          <meta name="description" content={meta.description} />
        </Helmet>

        <PaperHeader
          kicker="ABOUT · SPATIAL DECISION INTELLIGENCE"
          title="About me"
          lines={["ABOUT ME"]}
          accent="ME"
          meta="PhD candidate · Architecture · Penn State University"
        />

        <Container className="About-header">
          <Row className="mb-5 pt-5">
            {/* Left column: the portrait window, then who and where as plain text */}
            <Col lg="5" className="mb-5 mb-lg-0">
              <div className="about-side">
                <Reveal as="figure" className="pp-panel about-portrait">
                  <PanelBar label="Portrait.jpg" />
                  <DitherImage src={profilePic} alt="Portrait of Yuxiang Dong" width={200} height={200} threshold={118} mode="reveal" />
                </Reveal>
                <div className="about-id pp-clear">
                  <p className="about-id__name">Yuxiang Dong, MLA, BA</p>
                  <p className="about-id__lines">
                    PhD Candidate in Architecture <br />
                    PhD Minor in Operations Research <br />
                    Penn State University
                  </p>
                  <a className="about-id__mail" href="mailto:dongyuxiang@psu.edu">
                    Email: dongyuxiang@psu.edu
                  </a>
                </div>
              </div>
            </Col>

            {/* Right column: text, the reviews chart, then the game window */}
            <Col lg="7">
              <SectionHead index="01" title="About me" />
              <div className="about-text pp-clear">
                <p className="about-label">{dataabout.title}</p>
                <p className="about-lead">{dataabout.aboutme}</p>
                <p className="about-bio">
                  I am Yuxiang Dong, MLA, BA, and a PhD candidate in Architecture (PhD minor in Operations Research) at Penn State University. My work sits at the intersection of landscape architecture, environmental modeling, and data science, with a core focus on what I call spatial decision intelligence. I am interested in one central question: how can we design and plan landscapes that are both resilient and fair, while making complex decisions more transparent for planners, designers, and communities.
                </p>
                <p className="about-bio">
                  My research develops AI assisted and optimization based tools for green infrastructure and spatial planning. I build spatially explicit models that link land use, transportation, ecosystem services, and air quality, and use methods such as multi objective optimization, deep learning surrogates, and decision analysis. These tools are meant to support real decisions, such as where to place green infrastructure for PM2.5 mitigation, how to balance traffic efficiency with habitat quality, or how to improve access to urban nature across different neighborhoods.
                </p>
              </div>

              <SectionHead index="02" title="Reviewer Activities" note="Peer review" />
              <div className="about-text pp-clear">
                <p className="about-note">
                  Completed <strong>{totalReviews}</strong> reviews for <strong>{totalJournals}</strong> journals in total, most for {topJournal} (<strong>{topCount}</strong>).
                </p>
                <p className="about-label">Completed reviews by journal</p>
                <ReviewChart narrow={narrow} />
              </div>

              <SectionHead index="03" title="Take a break..." note="Sandbox" />
              <Reveal className="about-game">
                <GameWindow />
              </Reveal>
            </Col>
          </Row>
        </Container>
      </div>
    </HelmetProvider>
  );
};
