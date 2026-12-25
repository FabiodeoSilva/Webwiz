import { describe, expect, it } from "vitest";
import { allHold, gateFailures, misses, playableHolds, report, TARGETS, type Machine, type Playable, type Run } from "../e2e/bench/large-page-report";
import type { Summary } from "../e2e/bench/debris-tape";

const s = (p95: number, max = p95): Summary => ({ n: 100, p50: p95 / 2, p95, p99: max, max, mean: p95 / 2 });
const run = (o: Partial<Run> = {}): Run => ({
  fixture: "Long", phase: "tour", fps: 60, gameFrameMs: s(3), prePaintMs: s(1), rafGapMs: { ...s(17, 40), mean: 16.7 }, looseAtoms: 0, layerElements: 40, longGaps: [], ...o,
});
const start = (medianMs: number): Playable => ({ fixture: "Long", times: [medianMs], medianMs });
const machine = (reference: boolean): Machine => ({ cpu: "CPU", logicalCores: 8, totalMemoryGb: 16, os: "os", chrome: "1", commit: "abc", reference });

describe("the large-page gate (owner decision 3)", () => {
  it("passes only when the longest fixture's start-up and both phases meet every target", () => {
    const both = [run(), run({ phase: "damage" })];
    expect(gateFailures("Long", [start(300)], both)).toEqual([]);
    expect(gateFailures("Long", [start(501)], both)).toEqual(["start-up: playable"]);
    expect(gateFailures("Long", [start(300)], [run({ rafGapMs: s(17, 101) }), run({ phase: "damage", fps: 54 })])).toEqual(["tour: longest gap", "damage: fps"]);
    // Other fixtures don't count against it.
    expect(gateFailures("Long", [start(300), { ...start(900), fixture: "Other" }], [...both, run({ fixture: "Other", fps: 30 })])).toEqual([]);
  });
  it("fails a lane with nothing to judge", () => {
    expect(gateFailures("Long", [], [run(), run({ phase: "damage" })])).toEqual(["Long: nothing to judge"]);
    expect(gateFailures("Long", [start(300)], [run()])).toEqual(["Long: nothing to judge"]);
  });
});

describe("the large-page report", () => {
  it("names each target a run misses, and a run on every boundary meets them all", () => {
    expect(misses(run())).toEqual([]);
    expect(misses(run({ fps: TARGETS.fps, gameFrameMs: s(TARGETS.gameP95Ms), prePaintMs: s(TARGETS.prePaintP95Ms), rafGapMs: s(17, TARGETS.longestGapMs) }))).toEqual([]);
    expect(misses(run({ fps: 54.9 }))).toEqual(["fps"]);
    expect(misses(run({ gameFrameMs: s(4.01) }))).toEqual(["game p95"]);
    expect(misses(run({ prePaintMs: s(4.5) }))).toEqual(["pre-paint p95"]);
    expect(misses(run({ rafGapMs: s(17, 101) }))).toEqual(["longest gap"]);
  });

  it("start-up holds at 500 ms and not above", () => {
    expect(playableHolds(start(500))).toBe(true);
    expect(playableHolds(start(501))).toBe(false);
  });

  it("everything holds only if every run and start-up does, and there was something to judge", () => {
    expect(allHold([start(300)], [run(), run({ phase: "damage" })])).toBe(true);
    expect(allHold([start(300)], [run(), run({ phase: "damage", fps: 50 })])).toBe(false);
    expect(allHold([start(600)], [run()])).toBe(false);
    expect(allHold([], [run()])).toBe(false);
    expect(allHold([start(300)], [])).toBe(false);
  });

  it("the report flags a machine that isn't the reference, and names every miss", () => {
    const text = report(machine(false), [start(600)], [run({ phase: "damage", fps: 50, rafGapMs: s(17, 130) })]);
    expect(text).toContain("Not the reference machine");
    expect(text).toContain("Not every target met");
    expect(text).toContain("missed: fps, longest gap");
    expect(text).toContain("| Long | 600 ms | 600 | **missed** |");
    const ok = report(machine(true), [start(300)], [run()]);
    expect(ok).toContain("Run on the reference machine.");
    expect(ok).toContain("Every target met.");
    expect(ok).not.toContain("## Long gaps");
  });

  it("lists every long gap with its step and what the browser saw", () => {
    const text = report(machine(true), [start(300)], [
      run({ rafGapMs: s(17, 533), longGaps: [
        { ms: 533, step: "4: place", frame: { ms: 520, layoutMs: 12, scripts: [{ file: "game.js", ms: 480 }] } },
        { ms: 183, step: "7: jump" },
      ] }),
      run({ phase: "damage" }),
    ]);
    expect(text).toContain("## Long gaps");
    expect(text).toContain("| Long | tour | 533 ms | 4: place | long frame 520 ms: game.js 480 ms; style and layout 12 ms |");
    expect(text).toContain("| Long | tour | 183 ms | 7: jump | no long frame reported (the main thread wasn't busy) |");
    expect(text.match(/\| Long \| (tour|damage) \| \d+ ms \|/g)).toHaveLength(2);
  });
});
