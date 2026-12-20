import { describe, expect, it } from "vitest";
import { COUNTS, PROFILES, ratio, scenarioOf, summarize, tapeAt, tapeView } from "../e2e/bench/debris-tape";
import { traceReport } from "../e2e/bench/trace";

describe("debris benchmark evidence", () => {
  it("uses deterministic, unique and finite poses at exact planned counts within synthetic group budgets", () => {
    for (const profile of PROFILES) for (const count of COUNTS) {
      const s = scenarioOf(count, profile);
      expect(Math.ceil(count / s.groupSize)).toBeLessThanOrEqual(150);
      for (const frame of [0, 1, 60, 89, 1000]) {
        const a = tapeAt(s, frame);
        expect(a).toEqual(tapeAt(s, frame));
        expect(a).toHaveLength(count);
        expect(new Set(a.map((x) => x.atom.id)).size).toBe(count);
        expect(a.every(({ atom }) => [atom.x, atom.y, atom.w, atom.h, atom.angle].every(Number.isFinite))).toBe(true);
      }
      expect(tapeAt(s, 0).map((a) => a.atom.id)).toEqual(tapeAt(s, 1).map((a) => a.atom.id));
    }
    expect(() => scenarioOf(31, "dense")).toThrow();
  });

  it("a native scroll jump changes the viewport, not the document-anchored positions or IDs", () => {
    const s = scenarioOf(512, "mixed-scroll");
    expect(tapeView(s, 60).y).toBe(80000);
    expect(tapeView(s, 59).y).toBeLessThanOrEqual(50100);
    expect(tapeAt(s, 60).some((x) => x.atom.y > 80000)).toBe(true);
    expect(tapeAt(s, 60).some((x) => x.atom.y < 51000)).toBe(true);
    expect(tapeAt(s, 60).map((x) => x.phase)).toEqual(tapeAt(s, 59).map((x) => x.phase));
  });

  it("reports nearest-rank percentiles; empty/invalid samples and a zero denominator never fabricate ratios", () => {
    expect(summarize([4, 1, 3, 2])).toEqual({ n: 4, p50: 2, p95: 4, p99: 4, max: 4, mean: 2.5 });
    expect(summarize(Array.from({ length: 100 }, (_, i) => i + 1)).p95).toBe(95);
    expect(() => summarize([])).toThrow();
    expect(() => summarize([NaN])).toThrow();
    expect(() => summarize([-1])).toThrow();
    expect(ratio(0, 5)).toBeNull();
    expect(ratio(10, 5)).toBe(0.5);
  });

  it("counts only layouts on the marked rendering thread inside a draw interval (planted fault)", () => {
    const r = traceReport([
      { name: "Layout", ts: 1, dur: 100, pid: 1, tid: 2 },
      { name: "ww-debris-draw-start:0", ts: 10, pid: 1, tid: 2 },
      { name: "Layout", ts: 12, dur: 100, pid: 1, tid: 2 },
      { name: "Layout", ts: 13, dur: 100, pid: 1, tid: 3 },
      { name: "ww-debris-draw-end:0", ts: 20, pid: 1, tid: 2 },
      { name: "Layout", ts: 30, dur: 100, pid: 1, tid: 2 },
    ], "renderer");
    expect(r.drawSpans).toBe(1);
    expect(r.forcedLayoutsInDraw).toBe(1);
    expect(() => traceReport([], "renderer")).toThrow();
  });

  it("pairs equal-time marks out of delivery order and rejects incomplete or cross-thread frames", () => {
    const marker = (name: string, ts: number, tid = 2) => ({ name, ts, pid: 1, tid });
    const r = traceReport([
      marker("ww-debris-draw-end:0", 10), marker("ww-debris-draw-start:0", 10),
      marker("ww-debris-draw-start:1", 20), // no matching end
      marker("ww-debris-draw-end:2", 30), // no matching start
      marker("ww-debris-draw-start:3", 40), marker("ww-debris-draw-end:3", 41, 3),
      marker("ww-debris-draw-start:4", 50), marker("ww-debris-draw-start:4", 51), marker("ww-debris-draw-end:4", 52),
      marker("ww-debris-draw-end:5", 61), marker("ww-debris-draw-start:5", 60),
    ], "renderer");
    expect(r.drawFrameIds).toEqual([0, 5]);
    expect(r.invalidDrawFrames).toEqual([1, 2, 3, 4]);
    expect(r.drawSpans).toBe(2);
  });

  it("requires a trace marker and attributes game forced layouts to the actual script", () => {
    expect(() => traceReport([], "game")).toThrow();
    const tagged = { beginData: { stackTrace: [{ url: "chrome-extension://test/game.js" }] } };
    expect(traceReport([
      { name: "Layout", ts: 1, dur: 200, args: tagged },
      { name: "ww-debris-game-trace", ts: 10 },
      { name: "Layout", ts: 20, dur: 300, args: tagged },
      { name: "Layout", ts: 30, dur: 100 },
    ], "game").gameForcedLayouts).toBe(1);
  });
});
