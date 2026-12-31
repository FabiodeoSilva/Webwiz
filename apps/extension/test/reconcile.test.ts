// P3 A2, L7 stage 2: only the regions a layout change affects are reconciled (lib/pieces/reconcile.ts).
import { describe, expect, it } from "vitest";
import { keptKey, planEpoch, rigidBlocks, type EpochPiece, type LineRecord } from "../lib/pieces/reconcile";

const lines = (block: string, y0: number, n: number, x0 = 100, w = 600): LineRecord[] =>
  Array.from({ length: n }, (_, i) => ({ block, start: i * 80, end: i * 80 + 79, x0, x1: x0 + w, y: y0 + i * 22 }));

describe("rigid blocks (P3 A2)", () => {
  it("a late image above shifts the blocks below it, and they stay whole", () => {
    const before = [...lines("a:0", 100, 3), ...lines("b:0", 200, 4)];
    const after = [...lines("a:0", 400, 3), ...lines("b:0", 500, 4)];
    const r = rigidBlocks(before, after);
    expect(r.get("a:0")).toEqual({ dx: 0, dy: 300 });
    expect(r.get("b:0")).toEqual({ dx: 0, dy: 300 });
  });
  it("a block that reflowed (other line breaks, another width, lines that moved apart, gone) is not rigid", () => {
    const before = [...lines("a:0", 100, 3), ...lines("b:0", 200, 3), ...lines("c:0", 300, 3), ...lines("d:0", 400, 3)];
    const after = [
      ...lines("a:0", 100, 4).map((l, i) => ({ ...l, start: i * 60, end: i * 60 + 59 })), // a narrower column
      ...lines("b:0", 200, 3, 100, 500), // same breaks, another width
      ...lines("c:0", 300, 3).map((l, i) => (i === 2 ? { ...l, y: l.y + 40 } : l)), // a figure pushed one line down
    ];
    const r = rigidBlocks(before, after);
    expect([...r.keys()]).toEqual([]);
  });
  it("a block that didn't move is rigid with no shift", () => {
    const r = rigidBlocks(lines("a:0", 100, 2), lines("a:0", 100, 2));
    expect(r.get("a:0")).toEqual({ dx: 0, dy: 0 });
  });
});

const piece = (key: string, o: Partial<EpochPiece<string>> = {}): EpochPiece<string> => ({
  key, cohort: key, held: false, resting: true, blocks: ["a:0"], intact: true, support: ["a:0"], box: { x: 300, y: 100, w: 40, h: 18 }, ...o,
});

describe("the epoch plan (P3 A2)", () => {
  const rigid = new Map([["a:0", { dx: 0, dy: 300 }], ["b:0", { dx: 0, dy: 300 }], ["c:0", { dx: 0, dy: 0 }]]);
  it("a resting piece of a shifted block, on a shifted line, moves with it", () => {
    const plan = planEpoch([piece("p")], rigid, null);
    expect(plan.keep.get("p")).toEqual({ dx: 0, dy: 300 });
    expect(plan.heal).toEqual([]);
  });
  it("everything else is restored, each with its reason, and held pieces stay as they are", () => {
    const plan = planEpoch([
      piece("held", { held: true, blocks: ["x:0"] }),
      piece("flying", { resting: false }),
      piece("rule", { blocks: null }),
      piece("reflowed", { blocks: ["x:0"] }),
      piece("changed", { intact: false }),
      piece("floating", { support: [] }),
      piece("on-reflowed", { support: ["x:0"] }),
      piece("apart", { support: ["c:0"] }),
      piece("in-jay", { box: { x: 300, y: 100, w: 40, h: 18 } }),
    ], rigid, { x: 290, y: 380, w: 40, h: 60 });
    expect(plan.keep.size).toBe(0);
    expect(plan.heal).not.toContain("held");
    expect(plan.reasons).toEqual({ flying: 1, "not-text": 1, "source-reflowed": 1, "source-changed": 1, "no-support": 1, "support-reflowed": 1, "moved-apart": 1, "traps-jay": 1 });
  });
  it("a cohort heals together: one piece that must go takes the rest with it", () => {
    const plan = planEpoch([piece("p", { cohort: "k" }), piece("q", { cohort: "k", blocks: ["x:0"] }), piece("r")], rigid, null);
    expect(plan.heal.sort()).toEqual(["p", "q"]);
    expect(plan.reasons).toEqual({ "source-reflowed": 1, cohort: 1 });
    expect([...plan.keep.keys()]).toEqual(["r"]);
  });
  it("a piece resting on kept pieces moves with them; on a restored one it is restored", () => {
    const plan = planEpoch([
      piece("base"),
      piece("top", { support: [], on: ["base"] }),
      piece("gone", { blocks: ["x:0"] }),
      piece("on-gone", { support: [], on: ["gone"] }),
    ], rigid, null);
    expect([...plan.keep.keys()].sort()).toEqual(["base", "top"]);
    expect(plan.reasons).toEqual({ "source-reflowed": 1, "no-support": 1 });
  });
  it("damage is kept only for words of a block that only shifted", () => {
    expect(keptKey("a:0:128", rigid)).toBe(true);
    expect(keptKey("x:0:128", rigid)).toBe(false);
    expect(keptKey("rule-7:0:40", rigid)).toBe(false); // a rule's segment: its group is not a text block
  });
});
