// The fixed-timestep loop's arithmetic (extension doc, Section 5.6). The caller
// owns the clock and passes the frame's elapsed time in; this decides how many
// 1/60 s steps to run and how far drawing should interpolate between the last
// two states. At most 5 steps per frame: after a stall (a hidden tab, a long
// task) the extra time is dropped instead of being simulated in a burst.
import { FIXED_DT } from "./world.js";

export const MAX_SUBSTEPS = 5;

export type FixedSteps = {
  steps: number;
  /** Time carried into the next frame, always less than one step. */
  accumulator: number;
  /** How far between the previous and the current state to draw, in [0, 1). */
  alpha: number;
};

export const fixedSteps = (accumulator: number, elapsed: number): FixedSteps => {
  let acc = accumulator + (Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0);
  let steps = Math.floor(acc / FIXED_DT + 1e-9);
  if (steps > MAX_SUBSTEPS) {
    steps = MAX_SUBSTEPS;
    acc = (acc % FIXED_DT) + MAX_SUBSTEPS * FIXED_DT; // keep the phase, drop the backlog
  }
  acc = Math.max(0, acc - steps * FIXED_DT);
  return { steps, accumulator: acc, alpha: Math.min(acc / FIXED_DT, 1 - 1e-9) };
};
