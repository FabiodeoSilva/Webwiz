import { describe, expect, it } from "vitest";
import { seededRng } from "../src/rng.js";

describe("seededRng", () => {
  it("repeats its sequence for a seed, and stays in [0, 1)", () => {
    const a = seededRng(42);
    const b = seededRng(42);
    const xs = Array.from({ length: 1000 }, () => a());
    expect(Array.from({ length: 1000 }, () => b())).toEqual(xs);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(seededRng(43)()).not.toBe(xs[0]);
  });

  it("matches its test vectors (the same on every runtime)", () => {
    const r = seededRng(1);
    expect([r(), r(), r()].map((x) => Math.round(x * 2 ** 32))).toEqual(VECTORS);
  });
});

// mulberry32(1): 0.6270739405881613, … (the reference implementation's first outputs).
const VECTORS = [2693262067, 11749833, 2265367787];
