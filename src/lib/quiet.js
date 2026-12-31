// What the page in view is still downloading for itself (a project's
// images, its 3D model). The idle warm-up of the other pages waits for it
// rather than share the connection with it.
let held = 0;
let waiting = [];

/** Marks one download as under way; call the returned function when it ends. */
export function hold() {
  let over = false;
  held += 1;
  return () => {
    if (over) return;
    over = true;
    held -= 1;
    if (held) return;
    const ready = waiting;
    waiting = [];
    ready.forEach((resolve) => resolve());
  };
}

/** Resolves once nothing is held (at once, if nothing is). */
export function whenQuiet() {
  return held ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve();
}
