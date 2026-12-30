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

// R4 (external review 2026-12-30, finding 7): the steps are counted once, the
// remainder comes from that count (clamped to [0, FIXED_DT)), and the cap limits only
// the steps run. Before, `acc % FIXED_DT` in floating point could leave almost a
// whole step: a 10/60 s frame gave 5 steps, then one more with no time at all.
describe("fixedSteps counts once (R4)", () => {
  /** Steps, remainder and alpha, all consistent with each other. */
  const consistent = (r: ReturnType<typeof fixedSteps>, label: string) => {
    expect(r.accumulator, label).toBeGreaterThanOrEqual(0);
    expect(r.accumulator, label).toBeLessThan(FIXED_DT);
    expect(r.alpha, label).toBeGreaterThanOrEqual(0);
    expect(r.alpha, label).toBeLessThan(1);
    expect(Math.abs(r.alpha - r.accumulator / FIXED_DT), label).toBeLessThan(1e-9);
  };

  it("control: a frame of exactly n/60 s, from nothing, runs n steps up to the cap and leaves nothing", () => {
    const r = fixedSteps(0, 3 / 60);
    expect(r.steps).toBe(3);
    expect(r.accumulator).toBeLessThan(1e-9);
    expect(fixedSteps(r.accumulator, 0).steps).toBe(0);
  });

  it("sweeps n/60 s for n = 1…600, ±1e-12: min(n, 5) steps, a remainder of almost nothing, and no step with no time after it", () => {
    for (let n = 1; n <= 600; n++) {
      for (const nudge of [-1e-12, 0, 1e-12]) {
        const label = `n = ${n}, ${nudge}`;
        const r = fixedSteps(0, n / 60 + nudge);
        expect(r.steps, label).toBe(Math.min(n, MAX_SUBSTEPS));
        consistent(r, label);
        expect(r.accumulator, label).toBeLessThan(1e-9);
        expect(r.alpha, label).toBeLessThan(1e-6);
        // The next frame brings no time: nothing runs.
        expect(fixedSteps(r.accumulator, 0).steps, `${label}, then a frame with no time`).toBe(0);
      }
    }
  });

  it("past the cap keeps the phase: the fraction of a step left over is the frame's own", () => {
    const r = fixedSteps(0, 10.25 / 60);
    expect(r.steps).toBe(MAX_SUBSTEPS);
    consistent(r, "10.25 steps");
    expect(r.accumulator).toBeCloseTo(0.25 * FIXED_DT, 12);
    expect(r.alpha).toBeCloseTo(0.25, 9);
  });

  it("at normal frame rates, ten seconds: about 600 steps, every frame consistent", () => {
    for (const fps of [24, 30, 50, 59.94, 60, 75, 90, 120, 144, 165, 240]) {
      let acc = 0;
      let steps = 0;
      const frames = Math.round(fps * 10);
      for (let i = 0; i < frames; i++) {
        const r = fixedSteps(acc, 1 / fps);
        consistent(r, `${fps} fps, frame ${i}`);
        expect(r.steps, `${fps} fps, frame ${i}`).toBeLessThanOrEqual(Math.ceil(60 / fps) + 1);
        acc = r.accumulator;
        steps += r.steps;
      }
      expect(Math.abs(steps - (frames / fps) * 60), `${fps} fps`).toBeLessThanOrEqual(1);
    }
  });

  it("at 60 fps with real frame times (16.6 to 16.8 ms), one step a frame and never two then none", () => {
    let acc = 0;
    const seen: number[] = [];
    for (let i = 0; i < 600; i++) {
      const r = fixedSteps(acc, (16.6 + 0.2 * ((i * 7919) % 11) / 10) / 1000);
      consistent(r, `frame ${i}`);
      acc = r.accumulator;
      seen.push(r.steps);
    }
    expect(seen.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(595);
    expect(Math.max(...seen)).toBeLessThanOrEqual(2);
  });
});
