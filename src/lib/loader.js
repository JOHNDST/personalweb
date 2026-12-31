// The loading indicator.
//
// Its markup and styles live in public/index.html, so it is on screen as
// soon as the HTML arrives, before any script: a full-screen "LOADING_"
// with a block bar while the site starts. Once the first page is up, the
// same element comes back as a small box under the header whenever a page
// that is not downloaded yet is opened (the page in view stays put until
// the new one is ready).
//
// The bar fills on a clock (quick at first, then ever slower); loaderStep
// moves it on at the real milestones of the start-up.

const el = typeof document !== "undefined" ? document.getElementById("site-loader") : null;
const SHOW_AFTER = 150; // ms; a page that is ready sooner shows no indicator
let timer = 0;

/** Start-up milestone `n` (1, 2) is reached: fill the bar at least that far. */
export function loaderStep(n) {
  if (el && el.classList.contains("is-boot")) el.dataset.step = String(n);
}

/** A page is being fetched: show the indicator if it takes a moment. */
export function loaderShow() {
  if (!el || timer || el.classList.contains("is-on")) return;
  timer = window.setTimeout(() => {
    timer = 0;
    el.classList.add("is-on");
  }, SHOW_AFTER);
}

/** The page is on screen. */
export function loaderDone() {
  window.clearTimeout(timer);
  timer = 0;
  if (!el) return;
  el.classList.remove("is-on", "is-boot");
  delete el.dataset.step;
}
