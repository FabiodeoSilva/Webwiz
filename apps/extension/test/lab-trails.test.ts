import { describe, expect, it } from "vitest";
import { createTrails, headingDeg, TRAIL_DEFAULTS } from "../lib/lab-trails";

const STEP = 1 / 60;

describe("lab trails", () => {
  it("measures a steady piece's speed and direction, with no acceleration", () => {
    const trails = createTrails();
    for (let i = 0; i <= 30; i++) trails.push(i * STEP, [{ obj: "a", x: 300 * i * STEP, y: -400 * i * STEP }]);
    const [a] = trails.moving();
    expect(a!.vx).toBeCloseTo(300, 6);
    expect(a!.vy).toBeCloseTo(-400, 6);
    expect(a!.speed).toBeCloseTo(500, 6);
    expect(a!.accel).toBeCloseTo(0, 6);
    expect(headingDeg(a!.vx, a!.vy)).toBe(53); // up and to the right
  });

  it("measures a falling piece's acceleration", () => {
    const trails = createTrails();
    const g = 2200;
    for (let i = 0; i <= 40; i++) { const t = i * STEP; trails.push(t, [{ obj: "a", x: 0, y: 0.5 * g * t * t }]); }
    const [a] = trails.moving();
    expect(a!.accel).toBeCloseTo(g, -1); // within 10 px/s² of the gravity it falls under
    expect(headingDeg(a!.vx, a!.vy)).toBe(-90); // straight down
  });

  it("keeps only the last half second of tail, and drops a piece the game no longer reports", () => {
    const trails = createTrails();
    for (let i = 0; i <= 120; i++) trails.push(i * STEP, [{ obj: "a", x: 600 * i * STEP, y: 0 }, ...(i < 60 ? [{ obj: "b", x: 0, y: 500 * i * STEP }] : [])]);
    const moving = trails.moving();
    expect(moving.map((m) => m.obj)).toEqual(["a"]);
    const pts = moving[0]!.points;
    expect(pts.at(-1)!.t - pts[0]!.t).toBeLessThanOrEqual(TRAIL_DEFAULTS.keepS + 1e-9);
    expect(pts.at(-1)!.t - pts[0]!.t).toBeGreaterThan(TRAIL_DEFAULTS.keepS - 2 * STEP);
  });

  it("leaves out what rests, and lists the fastest first", () => {
    const trails = createTrails();
    for (let i = 0; i <= 20; i++) trails.push(i * STEP, [{ obj: "rest", x: 50, y: 50 }, { obj: "slow", x: 100 * i * STEP, y: 0 }, { obj: "fast", x: 900 * i * STEP, y: 0 }]);
    expect(trails.moving().map((m) => m.obj)).toEqual(["fast", "slow"]);
  });

  it("holds still while the game is stopped (the same moment again adds nothing)", () => {
    const trails = createTrails();
    for (let i = 0; i <= 20; i++) trails.push(i * STEP, [{ obj: "a", x: 300 * i * STEP, y: 0 }]);
    const before = trails.moving()[0]!;
    for (let k = 0; k < 50; k++) trails.push(20 * STEP, [{ obj: "a", x: 999, y: 999 }]);
    expect(trails.moving()[0]).toEqual(before);
  });
});
