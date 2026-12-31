import React, { Suspense, useEffect, useLayoutEffect } from "react";
import { Route, Routes, useParams } from "react-router-dom";
import withRouter from "../hooks/withRouter"
import { Socialicons } from "../components/socialicons";
import { CSSTransition, TransitionGroup } from "react-transition-group";
import { dataportfolio } from "../content_option";
import { loaderDone } from "../lib/loader";
import { modelFile } from "../lib/projectFiles";
import { About, Home, News, Portfolio, Project, Project3DView, Publications, Research, warmUp } from "./pages";

/**
 * Stands in for a page that could not be fetched (the connection dropped,
 * or the site was updated while this tab stayed open and the old bundle
 * is gone). After an update a reload is all it takes, so that is tried
 * once on its own.
 */
class PageBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    loaderDone();
    const key = `reloaded:${window.location.pathname}`;
    try {
      if (error && error.name === "ChunkLoadError" && navigator.onLine && !window.sessionStorage.getItem(key)) {
        window.sessionStorage.setItem(key, "1");
        window.location.reload();
      }
    } catch (e) {
      // no session storage: leave it to the button
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="pp" style={{ display: "grid", placeItems: "center", minHeight: "60vh", padding: 24 }}>
        <div className="px-frame px-window" style={{ padding: 24, textAlign: "center" }}>
          <p className="px-label">This page did not load</p>
          <p>Check the connection, then load it again.</p>
          <button type="button" className="px-btn" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }
}

/**
 * A route's page. It only mounts once the page's bundle has arrived: the
 * loading indicator goes at that moment, and the other pages start
 * downloading in the background.
 */
function Screen({ children }) {
  useLayoutEffect(() => {
    loaderDone();
    warmUp();
  }, []);
  return <PageBoundary>{children}</PageBoundary>;
}

function MarkdownRouter() {
  const { slug } = useParams();
  const file = `${process.env.PUBLIC_URL}/content/${slug}.md`;

  // Find the project in dataportfolio
  const project = dataportfolio.find(p => p.route && p.route.endsWith(`/${slug}`));
  let modelUrl = project ? project.model : null;

  let modelOriginal = modelUrl;
  if (modelUrl && !modelUrl.startsWith('http')) {
    // its light copy, where scripts/compress-models.mjs has made one
    modelOriginal = `${process.env.PUBLIC_URL}${modelUrl}`;
    modelUrl = modelFile(modelOriginal);
  }

  // the 3D viewer is fetched alongside the article, not after it
  if (modelUrl) Project3DView.preload();

  return <Project file={file} modelUrl={modelUrl} modelOriginal={modelOriginal} project={project} />;
}
//<Route path="/contact" element={<ContactUs />} />
const AnimatedRoutes = withRouter(({ location }) => {
  // The address bar moves the moment a link is followed; `location` only
  // follows once that page is ready. If the visitor steps back to the page
  // in view meanwhile, nothing is on its way any more.
  useEffect(() => {
    const onPop = () => {
      const key = (window.history.state && window.history.state.key) || "default";
      if (key === location.key) loaderDone();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [location.key]);

  return (
    <TransitionGroup className="page-stack">
      <CSSTransition
        key={location.key}
        timeout={{
          enter: 460,
          exit: 200,
        }}
        classNames="page"
        unmountOnExit
      >
        <Routes location={location}>
          <Route exact path="/" element={<Screen><Home /></Screen>} />
          <Route path="/about" element={<Screen><About /></Screen>} />
          <Route path="/news" element={<Screen><News /></Screen>} />
          <Route path="/portfolio" element={<Screen><Portfolio /></Screen>} />
          <Route path="/research" element={<Screen><Research /></Screen>} />
          <Route path="/publications" element={<Screen><Publications /></Screen>} />
          <Route path="/p/:slug" element={<Screen><MarkdownRouter /></Screen>} />
          <Route path="*" element={<Screen><Home /></Screen>} />
        </Routes>
      </CSSTransition>
    </TransitionGroup>
  );
});

// While a page that is not downloaded yet is on its way, the one in view
// stays (navigation is a React transition), so nothing shows in its place
// except on the very first load, which the loading screen covers. The
// social links wait for that first page too: below 992px they sit in the
// flow under it, and would jump when it arrived.
function AppRoutes() {
  return (
    <div className="s_c">
      <Suspense fallback={null}>
        <AnimatedRoutes />
        <Socialicons />
      </Suspense>
    </div>
  );
}

export default AppRoutes;
