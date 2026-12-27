import { describe, expect, it } from "vitest";
import { createRoomScale } from "../lib/lab-measure";

// A room whose inner left wall is at document x 240 and floor at document y 640, at 50 px a metre.
const scale = createRoomScale({ left: 240, floor: 640, pxPerMetre: 50 });

describe("the lab's grid as a measure (owner, 2026-12-27)", () => {
  it("reads a point as metres along the floor from the left wall and up from the floor, and as px", () => {
    expect(scale.at(240, 640)).toEqual({ x: 0, h: 0, xPx: 0, hPx: 0 });
    expect(scale.at(340, 565)).toEqual({ x: 2, h: 1.5, xPx: 100, hPx: 75 });
    // Below the floor reads as negative height, left of the wall as negative x: nothing is clamped.
    expect(scale.at(230, 650)).toEqual({ x: -0.2, h: -0.2, xPx: -10, hPx: -10 });
  });
  it("measures between two points: the straight distance, the run and the rise, in m and px", () => {
    const m = scale.between({ x: 240, y: 640 }, { x: 390, y: 440 });
    expect(m.distance).toBeCloseTo(5, 10);
    expect(m.distancePx).toBeCloseTo(250, 10);
    expect(m.run).toBeCloseTo(3, 10);
    expect(m.rise).toBeCloseTo(4, 10); // up is positive
    expect(scale.between({ x: 390, y: 440 }, { x: 240, y: 640 }).rise).toBeCloseTo(-4, 10);
  });
  it("snaps a point to the grid's nearest 20 cm crossing when asked", () => {
    expect(scale.snap({ x: 252, y: 633 })).toEqual({ x: 250, y: 630 });
    expect(scale.snap({ x: 254.9, y: 640 })).toEqual({ x: 250, y: 640 });
    expect(scale.snap({ x: 255.1, y: 640 })).toEqual({ x: 260, y: 640 });
  });
  it("formats metres to two decimals and px to whole numbers, for the readout", () => {
    expect(scale.metres(1.234)).toBe("1.23");
    expect(scale.metres(-0.004)).toBe("0.00");
    expect(scale.px(12.6)).toBe("13");
  });
});
