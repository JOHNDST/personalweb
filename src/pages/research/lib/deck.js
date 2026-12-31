import { useEffect, useRef, useSyncExternalStore } from "react";

// ── shared deck state ───────────────────────────────────────────────────
// A tiny store, so stages, the progress bar, the section index and the
// background can follow the deck without threading props through the page.
const state = { active: false, index: 0, count: 1, moving: false, dir: 0, id: null };
const listeners = new Set();

function update(patch) {
  let changed = false;
  Object.keys(patch).forEach((k) => {
    if (state[k] !== patch[k]) {
      state[k] = patch[k];
      changed = true;
    }
  });
  if (changed) listeners.forEach((l) => l());
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Live deck state for loops that run outside React (read only). */
export const deckState = state;

/** Re-renders when the selected (primitive) value changes. */
export function useDeck(select) {
  return useSyncExternalStore(
    subscribe,
    () => select(state),
    () => select(state)
  );
}

let goToId = null;

/** Moves the deck to the slide with this element id; false if no deck. */
export function deckGoTo(id) {
  return goToId ? goToId(id) : false;
}

// ── controller ──────────────────────────────────────────────────────────
export const DECK_MS = 750; // keep in step with the CSS transition
const WHEEL_GAP = 300; // ms of quiet that ends a wheel gesture
const HISTORY = 700; // ms of wheel history that tell momentum from a new gesture
const RECENT = 60; // ms of it that count as "now"

/** True if something between `el` and the page can still scroll by `dy`. */
function canScrollInside(el, dy, page) {
  for (let node = el; node && node !== page; node = node.parentElement) {
    if (node.scrollHeight > node.clientHeight + 1) {
      const oy = getComputedStyle(node).overflowY;
      if (oy === "auto" || oy === "scroll") {
        if (dy > 0 && node.scrollTop + node.clientHeight < node.scrollHeight - 1) return true;
        if (dy < 0 && node.scrollTop > 0) return true;
      }
    }
  }
  return false;
}

// The site smooth-scrolls on its own; deck jumps must land instantly.
function jumpTo(y) {
  const root = document.documentElement;
  const behavior = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto";
  window.scrollTo(0, y);
  root.style.scrollBehavior = behavior;
}

/**
 * Full-page slides in the manner of fullPage.js: the page stops scrolling
 * natively and each wheel gesture, swipe or key press moves the whole
 * stack of slides (`[data-deck-index]` children of `deckRef`) by exactly
 * one, with an eased transform the compositor runs on its own. Input is
 * ignored until the slide lands, and the fading tail of a trackpad fling
 * never counts as a new gesture. Boxes that scroll (an open abstract)
 * scroll first. Inactive while the route transition runs.
 */
export function useSlideDeck(pageRef, deckRef, enabled) {
  const lastId = useRef(null);

  useEffect(() => {
    const page = pageRef.current;
    const deck = deckRef.current;

    if (!enabled || !page || !deck) {
      // Leaving deck mode (the window got smaller): stay on the same slide.
      const el = lastId.current && document.getElementById(lastId.current);
      if (el) jumpTo(el.getBoundingClientRect().top + window.scrollY);
      lastId.current = null;
      if (!deck) return undefined;
      // While the page scrolls natively, remember the slide on screen, so a
      // switch back to deck mode starts there.
      const onScroll = () => {
        let onScreen = null;
        deck.querySelectorAll(":scope > [data-deck-index]").forEach((k) => {
          if (k.getBoundingClientRect().top <= window.innerHeight * 0.4) onScreen = k;
        });
        lastId.current = onScreen && onScreen.id ? onScreen.id : null;
      };
      window.addEventListener("scroll", onScroll, { passive: true });
      return () => window.removeEventListener("scroll", onScroll);
    }

    let stops = [];
    let index = 0;
    let moving = false;
    let lockUntil = 0;
    let timer = 0;

    const settled = () =>
      page.parentElement && page.parentElement.childElementCount === 1 && !page.classList.contains("page-exit");

    const measure = () => {
      const vh = page.clientHeight;
      const total = deck.scrollHeight;
      stops = [...deck.querySelectorAll(":scope > [data-deck-index]")].map((el) => ({
        el,
        id: el.id || null,
        // a short last block (the footer) is shown bottom-aligned
        y: Math.max(0, Math.min(el.offsetTop, total - vh)),
      }));
      index = Math.min(index, Math.max(0, stops.length - 1));
    };

    const place = (animate) => {
      if (!stops[index]) return;
      deck.style.transition = animate ? "" : "none";
      deck.style.transform = `translate3d(0, ${-stops[index].y}px, 0)`;
      if (!animate) void deck.offsetHeight; // commit, so the next move animates
    };

    const land = () => {
      clearTimeout(timer);
      if (!moving) return;
      moving = false;
      lockUntil = performance.now() + 140;
      update({ moving: false });
    };

    const goTo = (i) => {
      const next = Math.max(0, Math.min(stops.length - 1, i));
      if (next === index || !stops[next]) return false;
      const dir = Math.sign(next - index);
      index = next;
      moving = true;
      update({ index, id: stops[index].id, moving: true, dir });
      place(true);
      clearTimeout(timer);
      timer = window.setTimeout(land, DECK_MS + 100); // if transitionend never comes
      return true;
    };

    const onTransitionEnd = (e) => {
      if (e.target === deck && e.propertyName === "transform") land();
    };

    // wheel / trackpad
    let events = [];
    let lastWheel = 0;
    let innerGesture = false;
    const onWheel = (e) => {
      if (!settled() || e.ctrlKey) return; // ctrl+wheel is page zoom
      const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? page.clientHeight : 1;
      const dy = e.deltaY * unit;
      if (Math.abs(dy) < Math.abs(e.deltaX * unit)) return; // mostly sideways
      // When the event happened, not when a busy page got round to it:
      // input queued up during a slide move still counts as that move's.
      const now = e.timeStamp || performance.now();
      if (now - lastWheel > WHEEL_GAP) innerGesture = false;
      lastWheel = now;
      if (canScrollInside(e.target, dy, page)) {
        innerGesture = true; // this gesture belongs to the inner box
        return;
      }
      e.preventDefault();
      const v = Math.abs(dy);
      events.push({ t: now, v });
      while (events.length && now - events[0].t > HISTORY) events.shift();
      if (moving || innerGesture || now < lockUntil) return;
      // A trackpad fling keeps sending ever smaller deltas for a second or
      // more after the slide it asked for. A new request is one that comes
      // after a quiet spell, or one that is picking up again.
      let recent = 0;
      let nRecent = 0;
      let older = 0;
      let nOlder = 0;
      events.forEach((x) => {
        if (now - x.t <= RECENT) {
          recent += x.v;
          nRecent += 1;
        } else {
          older += x.v;
          nOlder += 1;
        }
      });
      if (nOlder && (v < 4 || recent / nRecent < (older / nOlder) * 0.9)) return;
      goTo(index + (dy > 0 ? 1 : -1));
    };

    // keyboard
    const onKey = (e) => {
      if (!settled() || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      // A demo that plays with the keys (the sandbox) owns them while the
      // pointer is over it, whichever listener happens to run first.
      if (page.querySelector("[data-own-keys]:hover")) return;
      const t = e.target;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      let to = null;
      if (e.key === "ArrowDown" || e.key === "PageDown") to = index + 1;
      else if (e.key === "ArrowUp" || e.key === "PageUp") to = index - 1;
      else if (e.key === " ") {
        if (t && t.closest && t.closest("button, a, [role='button'], [role='tab']")) return;
        to = index + (e.shiftKey ? -1 : 1);
      } else if (e.key === "Home") to = 0;
      else if (e.key === "End") to = stops.length - 1;
      if (to === null) return;
      e.preventDefault();
      if (!moving) goTo(to); // held keys wait for each landing
    };

    // touch
    let touchY = null;
    let touchInner = false;
    const onTouchStart = (e) => {
      touchY = settled() && e.touches.length === 1 ? e.touches[0].clientY : null;
      touchInner = false;
    };
    const onTouchMove = (e) => {
      if (touchY === null || e.touches.length !== 1) return;
      const dy = touchY - e.touches[0].clientY;
      if (touchInner || canScrollInside(e.target, dy, page)) {
        touchInner = true;
        return;
      }
      e.preventDefault();
    };
    const onTouchEnd = (e) => {
      if (touchY === null) return;
      const dy = touchY - e.changedTouches[0].clientY;
      touchY = null;
      if (touchInner || moving || Math.abs(dy) < 40) return;
      goTo(index + (dy > 0 ? 1 : -1));
    };

    // Tabbing into another slide brings that slide in.
    const onFocus = (e) => {
      const el = e.target.closest && e.target.closest("[data-deck-index]");
      const i = stops.findIndex((s) => s.el === el);
      if (i >= 0 && i !== index) goTo(i);
    };

    measure();
    const start = stops.findIndex((s) => s.id && s.id === lastId.current);
    index = start >= 0 ? start : 0;
    jumpTo(0);
    place(false);
    update({ active: true, index, count: stops.length, id: stops[index] ? stops[index].id : null, moving: false });

    const ro = new ResizeObserver(() => {
      measure();
      place(false);
      update({ count: stops.length });
    });
    ro.observe(page);
    ro.observe(deck);

    goToId = (id) => {
      const i = stops.findIndex((s) => s.id === id);
      if (i < 0) return false;
      goTo(i);
      return true;
    };

    deck.addEventListener("transitionend", onTransitionEnd);
    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKey);
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    page.addEventListener("focusin", onFocus);

    return () => {
      clearTimeout(timer);
      ro.disconnect();
      goToId = null;
      deck.removeEventListener("transitionend", onTransitionEnd);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      page.removeEventListener("focusin", onFocus);
      deck.style.transform = "";
      deck.style.transition = "";
      lastId.current = stops[index] ? stops[index].id : null;
      update({ active: false, moving: false });
    };
  }, [pageRef, deckRef, enabled]);
}
