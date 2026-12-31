// The tree game's auto plan: where would the visitor's ten trees do the
// most for one goal? Trees are picked greedily, one at a time, each where it
// helps most alongside those already picked. Then each tree in turn tries
// the most promising other spots and moves if the goal improves. That second
// pass starts from whichever is better, the greedy plan or the visitor's
// own, so the result is never worse than the visitor's. Every plan is scored
// by the game's own models, with the trees full grown. The work comes in
// steps of one model run each, so the page can run it between frames.

import { N, PLANTABLE } from "./district";
import { simulate } from "./sim";

/** Each goal as a number to bring down, read from a model run. */
export const GOALS = {
  heat: (r) => r.streetTemp,
  water: (r) => r.runoff,
  access: (r) => -r.near,
};

const SHORTLIST = 24; // spots rechecked for each pick, and tried for each move
const EPS = 1e-9;

/**
 * A planner for `count` trees on top of the district's own, for one goal.
 * Call `step()` until `done`; `cells` is then the plan and `score` its goal.
 * `mine` is the visitor's plan (cells).
 */
export function makePlanner(district, prep, params, goal, count, mine) {
  const own = new Set(district.trees);
  let runs = 0;
  const score = (cells) => {
    runs++;
    const m = new Map();
    own.forEach((c) => m.set(c, 1));
    cells.forEach((c) => m.set(c, 1));
    return GOALS[goal](simulate(district, prep, m, params));
  };

  const free = [];
  for (let c = 0; c < N * N; c++) if (PLANTABLE[district.kind[c]] && !own.has(c)) free.push(c);
  const yours = mine.filter((c) => !own.has(c) && PLANTABLE[district.kind[c]]);
  const n = Math.min(count, free.length);
  const total = 1 + free.length + 2 * n * SHORTLIST + 1;
  // what each spot did for the goal the last time it was tried: a tree helps
  // less as others go in near it, so the best of these are the ones worth rechecking
  const gain = new Map();
  const top = (taken) =>
    free
      .filter((c) => !taken.has(c))
      .sort((a, b) => gain.get(b) - gain.get(a) || a - b)
      .slice(0, SHORTLIST);

  let phase = "start";
  let now = 0; // the goal with the trees picked so far
  let picked = [];
  let list = [];
  let at = 0;
  let best = null;
  let plan = null; // { cells, s }: the plan the second pass works on
  let move = 0; // which of its trees is trying other spots

  const nextPick = () => {
    if (picked.length === n) {
      plan = { cells: picked, s: now };
      phase = yours.length === n ? "mine" : "move";
      if (phase === "move") nextMove(0);
      return;
    }
    list = top(new Set(picked));
    at = 0;
    best = { c: -1, s: Infinity };
    phase = "pick";
  };
  const nextMove = (t) => {
    move = t;
    if (move === plan.cells.length) {
      phase = "done";
      return;
    }
    list = top(new Set(plan.cells));
    at = 0;
    best = { c: -1, s: plan.s };
  };

  const step = () => {
    if (phase === "start") {
      now = score([]);
      at = 0;
      phase = "scan";
    } else if (phase === "scan") {
      const c = free[at++];
      gain.set(c, now - score([c]));
      if (at === free.length) nextPick();
    } else if (phase === "pick") {
      const c = list[at++];
      const s = score([...picked, c]);
      gain.set(c, now - s);
      if (s < best.s) best = { c, s };
      if (at === list.length) {
        picked = [...picked, best.c];
        now = best.s;
        nextPick();
      }
    } else if (phase === "mine") {
      const s = score(yours);
      if (s < plan.s - EPS) plan = { cells: yours, s };
      phase = "move";
      nextMove(0);
    } else if (phase === "move") {
      const c = list[at++];
      const cells = plan.cells.map((x, k) => (k === move ? c : x));
      const s = score(cells);
      if (s < best.s - EPS) best = { c, s, cells };
      if (at === list.length) {
        if (best.cells) plan = { cells: best.cells, s: best.s };
        nextMove(move + 1);
      }
    }
  };

  return {
    step,
    get done() {
      return phase === "done";
    },
    get progress() {
      return Math.min(1, runs / total);
    },
    get cells() {
      return plan ? plan.cells : [];
    },
    get score() {
      return plan ? plan.s : now;
    },
  };
}
