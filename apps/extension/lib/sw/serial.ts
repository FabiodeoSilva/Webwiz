// One queue for every state-changing task in the worker (docs/plans/H1.md, "The
// boundary"): claims, Store operations, the hand, link travel, ending the game. A
// task reads activeGame and inventory and writes, with nothing in between, so an
// operation is admitted entirely before or entirely after a claim. It lives in the
// coordinator instance, never in a module variable (CLAUDE.md rule 6); a worker
// restart drops it along with every task in flight.

/** Runs tasks one at a time, in the order they were queued. A failed task doesn't stop the next. */
export const createSerial = () => {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const run = tail.then(task, task);
    tail = run.catch(() => undefined);
    return run;
  };
};
