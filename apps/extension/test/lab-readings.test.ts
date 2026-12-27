import { describe, expect, it } from "vitest";
import { createReadings, type Sample } from "../lib/lab-readings";

const at = (t: number, x: number, y: number, onGround: boolean, extra: Partial<Sample> = {}): Sample =>
  ({ t, jay: { x, y, onGround }, props: [], freed: 0, refused: 0, fps: 60, ...extra });

describe("the lab's readings", () => {
  it("reads Jay's speed over a short window, and keeps the top speed on the ground", () => {
    const r = createReadings();
    // 200 px/s for a second, then 400 px/s for a second, all on the ground.
    for (let i = 0; i <= 60; i++) r.push(at(i / 60, i * 200 / 60, 600, true));
    expect(r.value().speed).toBeCloseTo(200, 0);
    for (let i = 1; i <= 60; i++) r.push(at(1 + i / 60, 200 + i * 400 / 60, 600, true));
    expect(r.value().speed).toBeCloseTo(400, 0);
    expect(r.value().topSpeed).toBeCloseTo(400, 0);
    // Standing still: the speed falls to 0, the top speed stays.
    for (let i = 1; i <= 30; i++) r.push(at(2 + i / 60, 600, 600, true));
    expect(r.value().speed).toBeCloseTo(0, 5);
    expect(r.value().topSpeed).toBeCloseTo(400, 0);
  });
  it("ignores a jump in place (a teleport) rather than reading it as speed", () => {
    const r = createReadings();
    r.push(at(0, 0, 600, true));
    r.push(at(1 / 60, 3000, 600, true));
    r.push(at(2 / 60, 3000, 600, true));
    expect(r.value().topSpeed).toBe(0);
  });
  it("reads a jump's rise from takeoff to its top, the fall from the top to the landing, and the landing speed", () => {
    const r = createReadings();
    r.push(at(0, 0, 600, true));
    // Up 118 px and down onto a step 40 px higher than the takeoff: rise 118, fall 78.
    const path = [600, 560, 520, 500, 488, 482, 490, 505, 522];
    path.forEach((y, i) => r.push(at((i + 1) / 60, 0, y, false)));
    r.push(at(10 / 60, 0, 560, true));
    const v = r.value();
    expect(v.jumps).toBe(1);
    expect(v.jump).toBe(118);
    expect(v.fall).toBe(78);
    // The last 38 px before the landing took a sixtieth of a second: 2280 px/s.
    expect(v.landing).toBeCloseTo(38 * 60, 0);
  });
  it("counts a walk off a ledge as a fall, not a jump", () => {
    const r = createReadings();
    r.push(at(0, 0, 300, true));
    for (let i = 1; i <= 10; i++) r.push(at(i / 60, i, 300 + i * i * 3, false));
    r.push(at(11 / 60, 11, 640, true));
    const v = r.value();
    expect(v.jumps).toBe(0);
    expect(v.jump).toBeNull();
    expect(v.fall).toBe(340);
  });
  it("reads the fastest piece, the pieces freed and the refusals since the last reset, and the lowest frame rate", () => {
    const r = createReadings();
    r.push(at(0, 0, 600, true, { freed: 5, refused: 1, props: [{ obj: "a", x: 0, y: 0 }] }));
    r.push(at(0.1, 0, 600, true, { freed: 7, refused: 1, fps: 52, props: [{ obj: "a", x: 30, y: 40 }] }));
    // A piece that vanished and came back far away (it went home) is not a speed.
    r.push(at(0.2, 0, 600, true, { freed: 9, refused: 3, fps: 58, props: [{ obj: "a", x: 3000, y: 40 }] }));
    const v = r.value();
    expect(v.pieceSpeed).toBeCloseTo(500, 5);
    expect(v.freed).toBe(4);
    expect(v.refused).toBe(2);
    expect(v.fpsLow).toBe(52);
    r.reset();
    r.push(at(0.3, 0, 600, true, { freed: 9, refused: 3, props: [{ obj: "a", x: 3000, y: 40 }] }));
    expect(r.value()).toMatchObject({ freed: 0, refused: 0, pieceSpeed: 0, topSpeed: 0, jumps: 0, jump: null, fall: null, fpsLow: 60 });
  });
});
