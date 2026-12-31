import { Component, createElement, lazy } from "react";
import { useLocation } from "react-router-dom";
import { loaderShow, loaderStep } from "../lib/loader";
import { articleOf, loadArticle } from "../lib/projectFiles";
import { whenQuiet } from "../lib/quiet";

// The pages, each its own bundle that is fetched the first time it is
// needed: a visit downloads the page it opens, not the whole site (three.js
// for Research, the chart library for About, the Markdown parser for the
// project pages, ...). Their stylesheets are the exception, see
// styles/site.js.

const RETRY_AFTER = 800; // ms

/** Runs an import, trying twice more if the network drops it. */
function attempt(load, left = 2) {
  return load().catch((err) => {
    if (left <= 0) throw err;
    return new Promise((resolve) => window.setTimeout(resolve, RETRY_AFTER)).then(() => attempt(load, left - 1));
  });
}

/** One shared request per bundle; a failed one may be made again. */
function once(load) {
  let request = null;
  return () => {
    if (!request) {
      request = attempt(load).catch((err) => {
        request = null;
        throw err;
      });
    }
    return request;
  };
}

const quiet = () => {};

/**
 * A page. Rendering it before its bundle has arrived shows the loading
 * indicator (routes.js takes it away once the page is on screen).
 *   load      imports the page;
 *   download  names the same module to require.ensure, which fetches the
 *             bundle without running it (see warmUp);
 *   also      starts whatever else the page will want straight away.
 * `preload` imports the page ahead of time.
 */
function page(load, download, also) {
  const get = once(load);
  const start = () => {
    if (also) also();
    return get();
  };
  // React.lazy keeps a failed import for good, so after a failure the next
  // visit to the page is given a fresh one (and fetches again). The visit
  // that failed keeps the one it has, and shows the failure.
  let Lazy;
  const fresh = () =>
    lazy(() => {
      loaderShow();
      return start().then(
        (module) => {
          loaderStep(2);
          return module;
        },
        (err) => {
          Lazy = fresh();
          throw err;
        }
      );
    });
  Lazy = fresh();
  let visit = { key: null, Lazy };
  const Page = (props) => {
    const { key } = useLocation();
    if (visit.key !== key) visit = { key, Lazy };
    return createElement(visit.Lazy, props);
  };
  Page.preload = () => start().then(quiet, quiet);
  Page.download = () => new Promise((resolve) => download(resolve, resolve));
  return Page;
}

/** Leaves a part that could not be fetched out, instead of failing its page. */
class PartBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * A heavy part of a page, in a bundle of its own (shown inside a Suspense).
 * `download`, as for a page, lets the idle warm-up fetch it ahead.
 */
function part(load, download) {
  const get = once(load);
  const Lazy = lazy(get);
  const Part = (props) => createElement(PartBoundary, null, createElement(Lazy, props));
  Part.preload = () => get().then(quiet, quiet);
  if (download) Part.download = () => new Promise((resolve) => download(resolve, resolve));
  return Part;
}

// ── parts ───────────────────────────────────────────────────────────────
/** The rotating 3D model of a project page (three.js and its loaders). */
export const Project3DView = part(() => import(/* webpackChunkName: "project-3d" */ "../components/Project3DView"));

/** The ASCII globe beside the news, on screens wide enough to show it. */
export const NewsGlobeCanvas = part(() => import(/* webpackChunkName: "news-globe" */ "../components/NewsGlobeCanvas"));
export const GLOBE_QUERY = "(min-width: 1025px)";

/** The tree game: a city district in 3D, on Research (dark) and About (light). */
export const CityGame = part(
  () => import(/* webpackChunkName: "city-game" */ "../components/citygame/CityGame"),
  (done, fail) => require.ensure(["../components/citygame/CityGame"], done, fail, "city-game")
);


// ── pages ───────────────────────────────────────────────────────────────
export const Home = page(
  () => import(/* webpackChunkName: "home" */ "../pages/home").then((m) => ({ default: m.Home })),
  (done, fail) => require.ensure(["../pages/home"], done, fail, "home")
);
export const About = page(
  () => import(/* webpackChunkName: "about" */ "../pages/about").then((m) => ({ default: m.About })),
  (done, fail) => require.ensure(["../pages/about"], done, fail, "about")
);
export const News = page(
  () => import(/* webpackChunkName: "news" */ "../pages/news"),
  (done, fail) => require.ensure(["../pages/news"], done, fail, "news"),
  () => {
    if (window.matchMedia && window.matchMedia(GLOBE_QUERY).matches) NewsGlobeCanvas.preload();
  }
);
export const Portfolio = page(
  () => import(/* webpackChunkName: "portfolio" */ "../pages/portfolio").then((m) => ({ default: m.Portfolio })),
  (done, fail) => require.ensure(["../pages/portfolio"], done, fail, "portfolio")
);
export const Research = page(
  () => import(/* webpackChunkName: "research" */ "../pages/research").then((m) => ({ default: m.Research })),
  (done, fail) => require.ensure(["../pages/research"], done, fail, "research")
);
export const Publications = page(
  () => import(/* webpackChunkName: "publications" */ "../pages/publications").then((m) => ({ default: m.Publications })),
  (done, fail) => require.ensure(["../pages/publications"], done, fail, "publications")
);
/** A project page: the Markdown article of /p/<slug>. */
export const Project = page(
  () => import(/* webpackChunkName: "project" */ "../components/MarkdownPage"),
  (done, fail) => require.ensure(["../components/MarkdownPage"], done, fail, "project")
);

// ── fetching ahead ──────────────────────────────────────────────────────
const BASE = process.env.PUBLIC_URL || "";
const ROUTES = [
  [/^\/about\/?$/, About],
  [/^\/news\/?$/, News],
  [/^\/portfolio\/?$/, Portfolio],
  [/^\/research\/?$/, Research],
  [/^\/publications\/?$/, Publications],
  [/^\/p\/./, Project],
];

/** The page a path of this site opens (unknown paths open Home). */
function pageAt(pathname) {
  const path = BASE && pathname.startsWith(BASE) ? pathname.slice(BASE.length) : pathname;
  const hit = ROUTES.find(([pattern]) => pattern.test(path));
  return hit ? hit[1] : Home;
}

/** Starts importing the page at `pathname`, and fetching a project page's article. */
export function preloadPath(pathname) {
  pageAt(pathname).preload();
  const article = articleOf(BASE && pathname.startsWith(BASE) ? pathname.slice(BASE.length) : pathname);
  if (article) loadArticle(article).then(quiet, quiet);
}

/**
 * Imports a page as soon as a link to it is pointed at, touched or focused,
 * a moment before the click that opens it.
 */
export function preloadOnIntent() {
  const onIntent = (e) => {
    const link = e.target && e.target.closest ? e.target.closest("a[href]") : null;
    if (!link || link.origin !== window.location.origin || link.target === "_blank") return;
    if (BASE && !link.pathname.startsWith(BASE)) return;
    preloadPath(link.pathname);
  };
  document.addEventListener("pointerover", onIntent, { passive: true });
  document.addEventListener("touchstart", onIntent, { passive: true });
  document.addEventListener("focusin", onIntent);
}

let warming = false;

/**
 * Once the page in view has settled, and has everything of its own (a
 * project's images and 3D model), downloads the others one at a time
 * while the browser is idle, so opening them later does not wait on the
 * network. Their code is only fetched, not run: running three.js would
 * stall the page in view for a moment, so that is left to the visit that
 * needs it. Left out on a data-saving or very slow connection, where a
 * page is only fetched when it is asked for.
 */
export function warmUp() {
  if (warming) return;
  warming = true;
  const net = navigator.connection;
  if (net && (net.saveData || /(^|-)2g$/.test(net.effectiveType || ""))) return;
  const idle = window.requestIdleCallback
    ? (fn) => window.requestIdleCallback(fn, { timeout: 4000 })
    : (fn) => window.setTimeout(fn, 600);
  // the tree game (on About and Research) right after three.js, which comes with Research
  const queue = [Research, CityGame, Portfolio, About, News, Publications, Home, Project];
  const next = () => {
    const Page = queue.shift();
    if (Page) whenQuiet().then(Page.download).then(() => idle(next));
  };
  const begin = () => window.setTimeout(() => idle(next), 1500);
  if (document.readyState === "complete") begin();
  else window.addEventListener("load", begin, { once: true });
}
