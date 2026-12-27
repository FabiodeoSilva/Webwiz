import { describe, expect, it } from "vitest";
import { nextScale, readGesture, type StrokePoint } from "../lib/lab-gestures";

const line = (x0: number, y0: number, x1: number, y1: number, ms: number, n = 12): StrokePoint[] =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n, t: (ms * i) / n }));
const loop = (cx: number, cy: number, r: number, turns: number, n = 40): StrokePoint[] =>
  Array.from({ length: n + 1 }, (_, i) => { const a = (2 * Math.PI * turns * i) / n; return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), t: i * 15 }; });

describe("the glove's gestures", () => {
  it("names quick straight swipes by their direction", () => {
    expect(readGesture(line(100, 100, 260, 110, 250))).toEqual({ kind: "swipe", dir: "right" });
    expect(readGesture(line(300, 100, 150, 90, 250))).toEqual({ kind: "swipe", dir: "left" });
    expect(readGesture(line(100, 100, 105, 250, 250))).toEqual({ kind: "swipe", dir: "down" });
    expect(readGesture(line(100, 300, 95, 150, 250))).toEqual({ kind: "swipe", dir: "up" });
  });

  it("isn't fooled: too short, too slow or too crooked is no swipe", () => {
    expect(readGesture(line(100, 100, 150, 100, 200))).toBeNull();
    expect(readGesture(line(100, 100, 300, 100, 1500))).toBeNull();
    const zigzag = [...line(100, 100, 200, 180, 100), ...line(200, 180, 300, 100, 100).slice(1).map((p) => ({ ...p, t: p.t + 100 }))];
    expect(readGesture(zigzag)).toBeNull();
    expect(readGesture([{ x: 1, y: 1, t: 0 }, { x: 1, y: 1, t: 400 }, { x: 1, y: 1, t: 500 }])).toBeNull();
  });

  it("names a loop drawn around something, with its centre and size", () => {
    const g = readGesture(loop(400, 300, 60, 1));
    expect(g?.kind).toBe("circle");
    if (g?.kind !== "circle") return;
    expect(g.centre.x).toBeCloseTo(400, -1);
    expect(g.centre.y).toBeCloseTo(300, -1);
    expect(g.radius).toBeCloseTo(60, -1);
    // Half a loop is an arc, not a circle; a tiny loop is a wobble.
    expect(readGesture(loop(400, 300, 60, 0.5))?.kind).not.toBe("circle");
    expect(readGesture(loop(400, 300, 8, 1))).toBeNull();
  });

  it("steps the time scale: right is faster, left slower down to a stop, and both ends hold", () => {
    const scales = [1, 0.5, 0.25, 0.1];
    expect(nextScale(scales, 1, "left")).toBe(0.5);
    expect(nextScale(scales, 0.1, "left")).toBe(0);
    expect(nextScale(scales, 0, "left")).toBe(0);
    expect(nextScale(scales, 0, "right")).toBe(0.1);
    expect(nextScale(scales, 0.25, "right")).toBe(0.5);
    expect(nextScale(scales, 1, "right")).toBe(1);
  });
});
