/* eslint-disable no-restricted-globals */
// The auto plan, off the page's thread: the worker rebuilds the district
// from its seed and wind, plans, and reports its progress as it goes.
import { makeDistrict } from "./district";
import { prepare } from "./sim";
import { makePlanner } from "./plan";

self.onmessage = ({ data }) => {
  const { seed, wind, rain, goal, count, mine } = data;
  const district = makeDistrict(seed);
  const planner = makePlanner(district, prepare(district, wind), { rain }, goal, count, mine);
  let told = 0;
  while (!planner.done) {
    planner.step();
    const now = performance.now();
    if (now - told > 100) {
      told = now;
      self.postMessage({ progress: planner.progress });
    }
  }
  self.postMessage({ cells: planner.cells });
};
