"use client";
import React, { Suspense, useEffect, useRef, useState } from "react";
import { GLOBE_QUERY, NewsGlobeCanvas } from "../app/pages";

/**
 * ASCII-rendered globe for the news page: the panel with its readout. The
 * globe itself (three.js, in NewsGlobeCanvas) is fetched only where the
 * panel shows, and turns with the window's scroll position.
 */
export function NewsGlobe({ items, focusIndex }) {
  const scrollRef = useRef(0);
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    const onScroll = () => { scrollRef.current = window.scrollY; };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // The panel is hidden below 1024px; don't pay for a WebGL context there.
  useEffect(() => {
    const mq = window.matchMedia(GLOBE_QUERY);
    const sync = () => setEnabled(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const item = items[focusIndex];

  return (
    <div className="news-globe">
      {enabled && (
        <Suspense fallback={null}>
          <NewsGlobeCanvas scrollRef={scrollRef} />
        </Suspense>
      )}

      {item && (
        <div className="news-globe-readout">
          <div className="news-globe-year">{item.year}</div>
          <div className="news-globe-date">{item.date}</div>
          <div className="news-globe-kind">
            {(item.cat && item.cat.label) || "UPDATE"}
            <span className="news-globe-count">
              {focusIndex + 1}/{items.length}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export default NewsGlobe;
