// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimLoose, createLedger, pieceObj } from "../lib/ledger";
import { letterAtoms, type LiveWord } from "../lib/pieces";
import { recordSource, sourceIntact } from "../lib/source";

const word = () => {
  const node = document.createTextNode(" Mxi ");
  document.body.append(node);
  const range = document.createRange();
  range.setStart(node, 1);
  range.setEnd(node, 4);
  const source = recordSource([range], 0);
  const box = { x: 100, y: 200, w: 23, h: 18 };
  const live: LiveWord = {
    key: "7:0:10",
    interval: { block: "7:0", start: 10, end: 13 },
    anchor: { kind: "text", block: { fp: 7, occ: 0, sec: 0, ord: 0, quote: "Mxi" }, offset: 10 },
    box, ranges: [range], rects: [box], source, unchanged: () => sourceIntact(source, 0),
    snapshot: { kind: "word", text: "Mxi", role: "body", w: 23 / 16, h: 18 / 16 },
    line: 1,
  };
  return { live, node };
};

const geometry = (overlap = false) => {
  const edges = [100, 112, 119, 123];
  vi.spyOn(Range.prototype, "getClientRects").mockImplementation(function (this: Range) {
    const i = this.startOffset - 1;
    const left = edges[i]! - (overlap && i === 1 ? 2 : 0);
    const r = new DOMRect(left, 200, edges[this.endOffset - 1]! - left, 18);
    return Object.assign([r], { item: (i: number) => i === 0 ? r : null });
  });
};
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

describe("P2 measured glyph sources", () => {
  it("preserves unequal glyph widths, source offsets, and exclusive ownership", () => {
    geometry();
    const { live } = word();
    const atoms = letterAtoms(live, 0, 0, 0)!;
    expect(atoms.map((a) => [a.key, a.snapshot.text, a.box.w, a.ranges[0]!.toString()])).toEqual([
      ["7:0:10", "M", 12, "M"],
      ["7:0:11", "x", 7, "x"],
      ["7:0:12", "i", 4, "i"],
    ]);
    expect(atoms.every((a) => sourceIntact(a.source, 0))).toBe(true);
    const ledger = createLedger();
    expect(claimLoose(ledger, new Map(atoms.map((a) => [a.key, a])), pieceObj(1), [atoms[1]!.key])).toHaveLength(1);
    expect(ledger.claim("bag", [live.interval])).toBe(false);
    expect(ledger.claim("other-letter", [atoms[0]!.interval])).toBe(true);
  });

  it("keeps overlapping geometry or mismatched normalized text as an intact word", () => {
    geometry(true);
    const { live } = word();
    expect(letterAtoms(live, 0, 0, 0)).toBeNull();
    expect(letterAtoms({ ...live, snapshot: { ...live.snapshot, text: "MXX" } }, 0, 0, 0)).toBeNull();
  });
});
