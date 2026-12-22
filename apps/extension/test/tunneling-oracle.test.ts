import { describe, expect, it } from "vitest";
import { bottomOver, crossingOracle, touchesRow, type Pose } from "../e2e/support/tunneling-oracle";

const line = { x0: 0, x1: 100, y: 100 };
const pose = (x: number, y: number, angle = 0): Pose => ({ x, y, w: 10, h: 20, angle });

describe("tunneling oracle (planted trajectories)", () => {
  it("catches a pass-through in the very first step", () => {
    expect(crossingOracle(pose(50, 89), line)(pose(50, 112))).toBe(true);
  });
  it("remembers above after partial penetration", () => {
    const crossed = crossingOracle(pose(50, 89), line);
    expect(crossed(pose(50, 96))).toBe(false);
    expect(crossed(pose(50, 106))).toBe(true);
  });
  it("does not call an upward crossing a failure", () => {
    expect(crossingOracle(pose(50, 110), line)(pose(50, 80))).toBe(false);
  });
  it("allows leaving the end of a one-way line", () => {
    expect(crossingOracle(pose(99, 85), line)(pose(120, 108))).toBe(false);
  });
  it("detects a first-step side entry from above", () => {
    expect(crossingOracle(pose(-10, 70), line)(pose(30, 110))).toBe(true);
  });
  it("allows entry from the side after already reaching the line height", () => {
    expect(crossingOracle(pose(-20, 95), line)(pose(10, 110))).toBe(false);
  });
  it("clears eligibility after leaving the footprint", () => {
    const crossed = crossingOracle(pose(50, 85), line);
    expect(crossed(pose(120, 90))).toBe(false);
    expect(crossed(pose(120, 105))).toBe(false);
    expect(crossed(pose(50, 110))).toBe(false);
  });
  it("does not count an airborne or below-row body as landed", () => {
    expect(touchesRow(pose(50, 70), [line])).toBe(false);
    expect(touchesRow(pose(50, 111), [line])).toBe(false);
  });
  it("recognizes actual contact including rotation and a neighboring line piece", () => {
    expect(touchesRow(pose(50, 90), [line])).toBe(true);
    expect(touchesRow(pose(50, 95, Math.PI / 2), [line])).toBe(true);
    expect(touchesRow(pose(130, 90), [line, { ...line, x0: 120, x1: 140 }])).toBe(true);
  });
  it("clips a tilted prop at a finite edge, instead of using its global AABB bottom", () => {
    const box = pose(0, 90, Math.PI / 4);
    expect(bottomOver(box, { x0: 6, x1: 100, y: 100 })).toBeLessThan(95);
    expect(bottomOver(box, { x0: 20, x1: 100, y: 100 })).toBeNull();
  });
});
