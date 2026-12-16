// B2-06: the drawn climb. The sim climbs in one step; the drawing eases over CLIMB_MS.
import { describe, expect, it } from "vitest";
import { CLIMB_MS, climbOffset, startClimb } from "../src/climb.js";

describe("the drawn ledge climb (B2-06)", () => {
  const c = startClimb({ x: 482, y: 2000 }, { x: 491, y: 1956 }, 1000);

  it("starts where he hung", () => expect(climbOffset(c, 1000)).toEqual({ x: -9, y: 44 }));

  it("has a readable 300 ms ease in and out, and is done after", () => {
    expect(CLIMB_MS).toBe(300);
    expect(climbOffset(c, 1000 + CLIMB_MS / 4).y).toBeGreaterThan(33);
    const half = climbOffset(c, 1000 + CLIMB_MS / 2);
    expect(half.y).toBeCloseTo(22); // midpoint of the path
    expect(climbOffset(c, 1000 + CLIMB_MS)).toEqual({ x: -0, y: 0 });
    expect(climbOffset(c, 5000)).toEqual({ x: -0, y: 0 });
  });

  it("no climb, no offset", () => expect(climbOffset(null, 1000)).toEqual({ x: 0, y: 0 }));
});
