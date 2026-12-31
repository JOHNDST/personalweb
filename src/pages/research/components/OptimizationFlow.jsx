import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import flowchartBg from "../../../assets/images/flowchart_outlines_dark.svg";

// Arrow paths traced over flowchart_outlines.svg, one group per loop step.
const STEP_PATHS = [
  // 0 · decision variables -> solution generation
  ["M256.26,108.64 L256.26,434.73"],
  // 1 · generation -> candidate maps
  [
    "M331.67,459.07c33.41-.72,20.88-367.93,76.3-366.59",
    "M331.67,459.07c26.63-.58,31.97-292.33,76.3-293.27",
    "M331.67,459.07c19.86-.43,42.71-216.79,76.29-219.92",
    "M331.67,459.07c13.1-.28,52.68-141.53,76.28-146.5",
    "M331.67,459.07c6.4-.14,60.59-67.61,76.3-72.98",
    "M331.67,459.07 L407.96,459.07",
  ],
  // 2 · maps -> objective functions
  [
    "M470.55,76.6c8.2-.51,14.38.69,18.18,1.7,47.2,12.56,54.66,83.13,95.2,87.9,2.46.29,4.64.29,6.34.2",
    "M470.56,76.6c5.67-.46,12.34-.14,18.18,1.7,58.97,18.65,44.05,173.06,94,181.72,2.21.38,4.82.57,7.55.32",
    "M470.56,76.6c3.15-.4,10.32-1.01,18.18,1.7,70.83,24.43,33.73,261.42,92.8,275.55,1.57.38,4.58.92,8.76.39",
    "M470.55,150.06c8.22-1.55,14.85-1.9,18.98-1.97,35.86-.63,53.19,16.39,94.4,17.54,2.47.07,4.64.07,6.33.05",
    "M470.55,150.06c6.42-1.25,11.59-1.36,14.98-1.06,45.42,3.99,48.85,104.44,97.2,110.45,2.89.36,5.47.36,7.54.22",
    "M470.55,150.06c4.62-.95,8.31-.67,10.98-.15,54.77,10.62,44.55,192.14,100,203.37,3.27.66,6.27.63,8.75.35",
    "M470.56,223.52c2.71-.04,6.51-.25,10.98-.99,45.55-7.53,60.2-54.07,102.4-57.16,1.75-.13,3.88-.21,6.33-.12",
    "M470.56,223.52c3.91-.72,7.74-.81,10.98-.99,45.58-2.45,55.78,33.32,101.2,36.67,2.68.2,5.29.12,7.53.05",
    "M470.56,223.52c5.11-1.41,8.97-1.21,10.98-.99,45.72,5.03,51.24,122.35,100,130.49,3.49.58,6.58.5,8.75.3",
    "M470.56,443.8c8.2.51,14.38-.69,18.18-1.7,47.2-12.56,54.66-83.13,95.2-87.9,2.46-.29,4.64-.29,6.34-.2",
    "M470.56,443.8c5.67.46,12.34.14,18.18-1.7,58.97-18.65,44.05-173.06,94-181.72,2.21-.38,4.82-.57,7.55-.32",
    "M470.56,443.8c3.15.4,10.32,1.01,18.18-1.7,70.83-24.43,33.73-261.42,92.8-275.55,1.57-.38,4.58-.92,8.76-.39",
    "M470.56,370.34c8.22,1.55,14.85,1.9,18.98-1.97,35.86.63,53.19-16.39,94.4-17.54,2.47-.07,4.64-.07,6.33-.05",
    "M470.56,370.34c6.42,1.25,11.59,1.36,14.98,1.06,45.42-3.99,48.85-104.44,97.2-110.45,2.89-.36,5.47-.36,7.54-.22",
    "M470.56,370.34c4.62.95,8.31.67,10.98.15,54.77-10.62,44.55-192.14,100-203.37,3.27-.66,6.27-.63,8.75.35",
    "M470.56,296.88c2.71.04,6.51.25,10.98.99,45.55,7.53,60.2-54.07,102.4-57.16,1.75.13,3.88.21,6.33.12",
    "M470.56,296.88c3.91.72,7.74.81,10.98.99,45.58-2.45,55.78-33.32,101.2-36.67,2.68-.2,5.29-.12,7.53-.05",
    "M470.56,296.88c5.11,1.41,8.97,1.21,10.98.99,45.72-5.03,51.24-122.35,100-130.49,3.49-.58,6.58-.5,8.75.3",
  ],
  // 3 · objectives -> NSGA-II
  [
    "M743.42,367.15c1.71-.21,4.85-.47,8.66,0,40.54,5.03,48,79.44,95.2,92.69,3.44.96,8.81,2.09,15.85,1.9",
    "M743.42,268.21c3.55-.69,7.04-.52,9.86,0,49.96,9.14,35.04,171.96,94,191.63,5.06,1.69,10.73,2.16,15.85,1.94",
    "M743.42,169.27c5.39-1.18,9.22-.47,11.06,0,59.07,14.89,21.97,264.8,92.8,290.56,6.3,2.29,12.16,2.34,15.86,2.05",
  ],
  // 4 · NSGA-II -> non-dominated sorting
  ["M940.87,437.09 L940.87,329.39"],
  // 5 · sorting -> selection, mutation, crossover
  ["M940.87,283.04 L940.87,248.67"],
  // 6 · back to the decision variables
  ["M940.87,202.24h0C940.87,90.75,850.5.38,739.01.38h-423.2c-32.1,0-58.27,25.41-59.5,57.21"],
];

// NSGA-II -> optimal spatial solutions, lit once a run has converged.
const OUTPUT_PATH =
  "M1016.29,463.05c4.66,1.29,9.13,1.42,13.25,0,48.19-16.52.95-225.47,48.8-241.74,3.1-1.05,6.62-1.31,10.64-.53";

// The box each step's arrows point at (x, y, w, h in SVG units).
const TARGETS = [
  [180.85, 437.06, 150.82, 44.01], // spatial solution generation
  [404, 40, 73, 457], // the six candidate maps
  [592.6, 133.38, 150.82, 256.69], // objective functions
  [865.46, 437.09, 150.82, 44.01], // NSGA-II
  [865.46, 283.04, 150.82, 44.01], // non-dominated sorting
  [865.46, 202.24, 150.82, 44.01], // selection, mutation, crossover
  [180.85, 64.64, 150.82, 44.01], // decision variables
];
const OUTPUT_BOX = [1091.25, 201.25, 150.82, 44.01];

const Box = ({ box, className }) => (
  <rect
    className={className}
    x={box[0] - 5}
    y={box[1] - 5}
    width={box[2] + 10}
    height={box[3] + 10}
    rx="4"
  />
);

/**
 * An arrow that draws itself from its start to its head, easing in and
 * out. With the path's length normalised to 1, the dash grows from nothing
 * to the whole path; the browser runs the animation, so the page carries
 * no animation library for it. The clock starts when the arrow appears
 * (left alone, it would start with the next frame).
 */
function DrawnPath({ d, seconds, markerEnd }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !el.animate) return undefined;
    const run = el.animate(
      { strokeDasharray: ["0px 1px", "1px 1px"] },
      { duration: seconds * 1000, easing: "cubic-bezier(0.42, 0, 0.58, 1)", fill: "backwards" }
    );
    run.startTime = performance.now();
    return () => run.cancel();
  }, [seconds]);
  return <path ref={ref} d={d} pathLength="1" strokeDasharray="1px 1px" strokeDashoffset="0px" markerEnd={markerEnd} />;
}

const VW = 1242.57;
const VH = 490.82;

/**
 * The spatial optimisation flowchart, whole, scaled to fit its pane.
 * `mode` is "explain" (one step at a time, `step` 0-6: that step's arrows
 * draw themselves and the box they point at is marked), "fast" (every
 * arrow running) or "hold" (converged: the output arrow lights up).
 */
export function OptimizationFlow({ mode = "explain", step = 0, cycle = 0 }) {
  const view = useRef(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = view.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const s = box.w && box.h ? Math.min(box.w / VW, box.h / VH) : 0;
  const tx = (box.w - VW * s) / 2;
  const ty = (box.h - VH * s) / 2;

  return (
    <div className="rs-flowview" ref={view}>
      <div
        className="rs-flow"
        style={{ width: VW, height: VH, transform: `translate(${tx}px, ${ty}px) scale(${s || 0.0001})` }}
      >
        <img src={flowchartBg} alt="Flow chart of a spatial multi-objective optimisation loop" className="rs-flow__bg" />
        <svg className={`rs-flow__svg is-${mode}`} viewBox={`0 0 ${VW} ${VH}`} aria-hidden="true">
          <defs>
            <marker id="rs-flow-head" markerWidth="4" markerHeight="4" refX="2" refY="2" orient="auto">
              <rect x="0" y="0" width="4" height="4" fill="#5f9c73" />
            </marker>
            <marker id="rs-flow-head-on" markerWidth="4" markerHeight="4" refX="2" refY="2" orient="auto">
              <rect x="0" y="0" width="4" height="4" fill="#7dff9a" />
            </marker>
          </defs>

          {STEP_PATHS.map((paths, i) => {
            if (mode === "explain" && i > step) return null;
            const current = mode === "explain" && i === step;
            return (
              <g key={i} className={current ? "rs-flow__now" : mode === "fast" ? "rs-flow__run" : "rs-flow__done"}>
                {paths.map((d, j) =>
                  current ? (
                    <DrawnPath key={`${cycle}-${i}-${j}`} d={d} seconds={1.1} markerEnd="url(#rs-flow-head-on)" />
                  ) : (
                    <path key={j} d={d} markerEnd={mode === "fast" ? undefined : "url(#rs-flow-head)"} />
                  )
                )}
              </g>
            );
          })}

          {mode === "explain" && <Box box={TARGETS[step]} className="rs-flow__target" />}

          {mode === "hold" && (
            <g className="rs-flow__now">
              <DrawnPath key={`out-${cycle}`} d={OUTPUT_PATH} seconds={1.2} markerEnd="url(#rs-flow-head-on)" />
              <Box box={OUTPUT_BOX} className="rs-flow__target" />
            </g>
          )}
        </svg>
      </div>
    </div>
  );
}
