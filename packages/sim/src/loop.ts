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

/** A count within this of a whole number of steps is that number: floating point's n/60 is never exact. */
const STEP_SLACK = 1e-9;

/**
 * Counts the steps once (R4; external review 2026-12-30, finding 7). The remainder
 * comes from that count, clamped to [0, FIXED_DT), and the cap limits only the steps
 * run: past it the backlog is dropped and the frame's own fraction of a step kept.
 * (Taking `acc % FIXED_DT` again after capping could leave almost a whole step,
 * which the next frame then ran with no time.)
 */
export const fixedSteps = (accumulator: number, elapsed: number): FixedSteps => {
  const acc = Math.max(0, accumulator) + (Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0);
  const owed = Math.floor(acc / FIXED_DT + STEP_SLACK);
  const remainder = Math.min(Math.max(0, acc - owed * FIXED_DT), FIXED_DT * (1 - STEP_SLACK));
  return { steps: Math.min(owed, MAX_SUBSTEPS), accumulator: remainder, alpha: remainder / FIXED_DT };
};
