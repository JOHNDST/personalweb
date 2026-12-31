import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import contentImages from "./contentImages.json";
import { hold } from "../lib/quiet";

// Images under public/content have web-size copies, listed (with every
// original's size) by scripts/compress-content-images.py and keyed by the
// original's path, so the Markdown keeps naming the originals. An image
// that is not listed is shown as it is.
const CONTENT_ROOT = `${process.env.PUBLIC_URL}/content/`;

const found = new Map();

function listed(pathname) {
  if (!found.has(pathname)) {
    let entry = null;
    if (pathname.startsWith(CONTENT_ROOT)) {
      try {
        const known = contentImages[decodeURI(pathname.slice(CONTENT_ROOT.length))];
        if (known) {
          entry = {
            ...known,
            original: pathname,
            copy: known.copy && CONTENT_ROOT + known.copy,
            small: known.small && CONTENT_ROOT + known.small,
          };
        }
      } catch (e) {
        // a path that is not valid in a URL: not one of the listed files
      }
    }
    found.set(pathname, entry);
  }
  return found.get(pathname);
}

/** The lightest file that has every pixel the image is drawn with. */
function fileFor(known, pixels) {
  if (known.small && known.smallWidth >= pixels) return known.small;
  return known.copy || known.original;
}

/** Device pixels across the image as it is drawn now, pinch zoom included. */
function pixelsAcross(el) {
  if (!el || !el.clientWidth) return Infinity;
  const zoom = window.visualViewport ? window.visualViewport.scale : 1;
  return el.clientWidth * (window.devicePixelRatio || 1) * Math.max(1, zoom) - 0.5;
}

// An article's images load a few at a time, those in view first and then
// in reading order, instead of all at once: the one being looked at gets
// the connection, not a twelfth of it. An image waiting its turn is this
// transparent pixel in the image's own box, which is what an image that
// is still loading looks like anyway.
const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const AT_ONCE = 2;
const TURN_ENDS = 15000; // ms; a slow image stops holding the others back, as if it were done

const waiting = new Set();
const loaded = new Map(); // image -> the file it last showed, so coming back to a page shows it at once
let loading = 0;
let count = 0;
let quiet = null;

function settle() {
  if (!quiet && (waiting.size || loading)) quiet = hold();
  if (quiet && !waiting.size && !loading) {
    quiet();
    quiet = null;
  }
}

function pump() {
  while (loading < AT_ONCE && waiting.size) {
    let next = null;
    waiting.forEach((entry) => {
      if (!next || (entry.inView && !next.inView) || (entry.inView === next.inView && entry.order < next.order)) next = entry;
    });
    waiting.delete(next);
    loading += 1;
    next.begin();
  }
  settle();
}

const watcher =
  typeof IntersectionObserver === "undefined"
    ? null
    : new IntersectionObserver(
        (changes) => {
          changes.forEach((change) => {
            const entry = change.target.__turn;
            if (entry) entry.inView = change.isIntersecting;
          });
        },
        { rootMargin: "200px 0px" }
      );

// Zooming in (or a larger window) can ask for more pixels than the file in
// place has: each image then checks whether it should move up to the next.
const mounted = new Set();
let checking = 0;
function recheck() {
  window.clearTimeout(checking);
  checking = window.setTimeout(() => mounted.forEach((check) => check()), 200);
}
if (typeof window !== "undefined") {
  window.addEventListener("resize", recheck);
  if (window.visualViewport) window.visualViewport.addEventListener("resize", recheck);
}

function ListedImage({ known, natural, alt, style, ...props }) {
  const ref = useRef(null);
  const [file, setFile] = useState(() => loaded.get(known.original) || null);
  const turn = useRef(null);

  // Its turn to load: taken when the element is on the page and its size known.
  useLayoutEffect(() => {
    if (file) return undefined;
    const el = ref.current;
    const entry = {
      order: (count += 1),
      inView: false,
      over: false,
      begin() {
        entry.timer = window.setTimeout(entry.end, TURN_ENDS);
        setFile(fileFor(known, pixelsAcross(el)));
      },
      end() {
        if (entry.over) return;
        entry.over = true;
        window.clearTimeout(entry.timer);
        loading -= 1;
        pump();
      },
    };
    turn.current = entry;
    el.__turn = entry;
    if (watcher) watcher.observe(el);
    waiting.add(entry);
    pump();
    return () => {
      if (watcher) watcher.unobserve(el);
      // left the page before or during its turn
      if (waiting.delete(entry)) settle();
      else entry.end();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Moves up to the larger file when the image is drawn larger than the one
  // in place can fill. The larger one is loaded off the page first, so the
  // picture changes over in one step and is never missing in between.
  useEffect(() => {
    if (!file) return undefined;
    let next = null;
    let here = true;
    const check = () => {
      const wanted = fileFor(known, pixelsAcross(ref.current));
      if (wanted === file || file !== known.small || next) return;
      const show = () => here && setFile(wanted);
      const drop = () => {
        next = null; // it did not arrive: the file in place stays, and a later check may ask again
      };
      next = new Image();
      next.src = wanted;
      if (next.decode) next.decode().then(show, drop);
      else {
        next.onload = show;
        next.onerror = drop;
      }
    };
    mounted.add(check);
    check();
    return () => {
      here = false;
      mounted.delete(check);
    };
  }, [file, known]);

  const finished = () => {
    if (file) loaded.set(known.original, file);
    if (turn.current) turn.current.end();
  };

  // A listed image is laid out with the original's proportions, at the
  // width the page has always shown it: every copy then fills exactly the
  // box the original did, and the box is there before anything has loaded,
  // so the text below does not jump as the images arrive.
  return (
    <img
      {...props}
      key={file ? "image" : "blank"}
      ref={ref}
      width={props.width || natural}
      src={file || BLANK}
      style={{ ...style, aspectRatio: `${known.width} / ${known.height}` }}
      decoding="async"
      alt={alt || ""}
      onLoad={file ? finished : undefined}
      onError={file ? finished : undefined}
    />
  );
}

export default function ContentImage({ src, alt, ...props }) {
  const known = listed(src);
  if (!known) return <img {...props} src={src} decoding="async" alt={alt || ""} />;
  return <ListedImage {...props} known={known} natural={known.copyWidth || known.width} alt={alt} />;
}
