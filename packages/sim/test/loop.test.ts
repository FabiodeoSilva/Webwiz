// The fixed-timestep accumulator (extension doc, Section 5.6): 1/60 s steps,
// at most 5 per frame, and the leftover fraction for interpolated drawing.
import { describe, expect, it } from "vitest";
import { FIXED_DT, MAX_SUBSTEPS, fixedSteps } from "../src/index.js";

describe("fixedSteps", () => {
  it("runs one step per 1/60 s of frame time, keeping the remainder", () => {
    const r = fixedSteps(0, 1.5 * FIXED_DT);
    expect(r.steps).toBe(1);
    expect(r.accumulator).toBeCloseTo(0.5 * FIXED_DT, 12);
    expect(r.alpha).toBeCloseTo(0.5, 9);
  });

  it("carries the remainder into the next frame", () => {
    const first = fixedSteps(0, 0.6 * FIXED_DT);
    expect(first.steps).toBe(0);
    const second = fixedSteps(first.accumulator, 0.6 * FIXED_DT);
    expect(second.steps).toBe(1);
    expect(second.alpha).toBeCloseTo(0.2, 9);
  });

  it("gives the same number of steps at 30, 60 and 144 frames per second over one second", () => {
    for (const fps of [30, 60, 144]) {
      let acc = 0;
      let steps = 0;
      for (let i = 0; i < fps; i++) {
        const r = fixedSteps(acc, 1 / fps);
        acc = r.accumulator;
        steps += r.steps;
      }
      expect(Math.abs(steps - 60), `${fps} fps`).toBeLessThanOrEqual(1);
    }
  });

  it("caps a long frame at 5 steps and drops the rest, so a stall never snowballs", () => {
    const r = fixedSteps(0, 1);
    expect(r.steps).toBe(MAX_SUBSTEPS);
    expect(r.accumulator).toBeLessThan(FIXED_DT);
    expect(r.alpha).toBeGreaterThanOrEqual(0);
    expect(r.alpha).toBeLessThan(1);
  });

  it("treats negative or non-finite frame time as none", () => {
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const r = fixedSteps(0.25 * FIXED_DT, bad);
      expect(r.steps).toBe(0);
      expect(r.accumulator).toBeCloseTo(0.25 * FIXED_DT, 12);
    }
  });
});
