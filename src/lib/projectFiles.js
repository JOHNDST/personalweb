// What a project page downloads besides its code: the article, the 3D
// model and the viewer's lighting map. Asking for them from here lets them
// arrive alongside the code that uses them instead of after it.
import contentModels from "../components/contentModels.json";
import { hold } from "./quiet";

const CONTENT_ROOT = `${process.env.PUBLIC_URL}/content/`;

// The map behind the viewer's "city" lighting (Potsdamer Platz, Poly Haven,
// CC0): the very file drei's preset fetches from GitHub, kept with the site
// so it comes over the connection that is already open.
export const LIGHTING = `${process.env.PUBLIC_URL}/lighting/potsdamer_platz_1k.hdr`;

/**
 * The file to load for a model: its light copy when
 * scripts/compress-models.mjs lists one, the model itself otherwise. The
 * copies are unpacked with WebAssembly; where a browser has that switched
 * off, the original still loads the way it always did.
 */
export function modelFile(url) {
  if (!url || !url.startsWith(CONTENT_ROOT) || typeof WebAssembly !== "object") return url;
  const copy = contentModels[url.slice(CONTENT_ROOT.length)];
  return copy ? CONTENT_ROOT + copy : url;
}

const asked = new Set();

/**
 * Starts downloading a file the 3D viewer will fetch() once its own code
 * has arrived. A preload is the one early request that fetch() then picks
 * up instead of repeating.
 */
export function preloadFile(url) {
  if (!url || asked.has(url) || typeof document === "undefined") return;
  asked.add(url);
  const link = document.createElement("link");
  link.rel = "preload";
  link.as = "fetch";
  link.crossOrigin = "anonymous";
  link.href = url;
  const done = hold();
  link.onload = done;
  link.onerror = done;
  document.head.appendChild(link);
}

const articles = new Map();

/** An article's Markdown; asked for once, however often it is opened. */
export function loadArticle(url) {
  let entry = articles.get(url);
  if (!entry) {
    entry = { text: null };
    entry.request = fetch(url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.statusText))))
      .then(
        (text) => {
          entry.text = text;
          return text;
        },
        (error) => {
          articles.delete(url); // the next visit asks again
          throw error;
        }
      );
    articles.set(url, entry);
  }
  return entry.request;
}

/** The Markdown if it has already arrived, else null. */
export function articleText(url) {
  const entry = articles.get(url);
  return entry ? entry.text : null;
}

/** Where the article of the project page at `path` (under the site root) lives. */
export function articleOf(path) {
  const slug = /^\/p\/([^/?#]+)/.exec(path);
  if (!slug) return null;
  try {
    return `${CONTENT_ROOT}${decodeURIComponent(slug[1])}.md`;
  } catch (e) {
    return null;
  }
}
