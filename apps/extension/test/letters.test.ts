// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimLoose, createLedger, pieceObj } from "../lib/ledger";
import { letterAtoms, type LiveWord } from "../lib/pieces";
import type { LetterBudget } from "../lib/pieces/letters";
import { recordSource, sourceIntact } from "../lib/source";

const word = (text = "Mxi", edges = [100, 112, 119, 123]) => {
  const node = document.createTextNode(` ${text} `);
  document.body.append(node);
  const range = document.createRange();
  range.setStart(node, 1);
  range.setEnd(node, 1 + text.length);
  const source = recordSource([range], 0);
  const x0 = Math.min(...edges), x1 = Math.max(...edges);
  const box = { x: x0, y: 200, w: x1 - x0, h: 18 };
  const live: LiveWord = {
    key: "7:0:10",
    interval: { block: "7:0", start: 10, end: 10 + text.length },
    anchor: { kind: "text", block: { fp: 7, occ: 0, sec: 0, ord: 0, quote: text }, offset: 10 },
    box, ranges: [range], rects: [box], source, unchanged: () => sourceIntact(source, 0),
    snapshot: { kind: "word", text, role: "body", w: box.w / 16, h: 18 / 16 },
    line: 1,
  };
  return { live, node };
};

/** Each code unit's left edge, by its offset in the text node (after the leading space): edges[i] to edges[i + 1]. */
const geometry = (overlap = false, edges = [100, 112, 119, 123], opts: { rtl?: boolean; dy?: number } = {}) => {
  vi.spyOn(Range.prototype, "getClientRects").mockImplementation(function (this: Range) {
    const i = this.startOffset - 1, j = this.endOffset - 1;
    // Right to left: the first code unit is rightmost.
    const at = (k: number) => opts.rtl ? edges[edges.length - 1 - k]! : edges[k]!;
    let left = Math.min(at(i), at(j)) - (overlap && i === 1 ? 2 : 0);
    const right = Math.max(at(i), at(j));
    const r = new DOMRect(left, 200 + (opts.dy ?? 0) * i, right - left, 18);
    left = 0;
    return Object.assign([r], { item: (k: number) => k === 0 ? r : null });
  });
};
afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

describe("P2 measured glyph sources", () => {
  it("preserves unequal glyph widths, source offsets, and exclusive ownership", () => {
    geometry();
    const { live } = word();
    const atoms = letterAtoms(live, 0, 0, 0) as LiveWord[];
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

  it("Hebrew letters run right to left; the same boxes in left-to-right order keep the word whole", () => {
    geometry(false, [100, 110, 118, 130], { rtl: true });
    const { live } = word("שלם", [100, 110, 118, 130]);
    const atoms = letterAtoms(live, 0, 0, 0) as LiveWord[];
    expect(atoms.map((a) => [a.snapshot.text, a.box.x])).toEqual([["ש", 118], ["ל", 110], ["ם", 100]]);
    vi.restoreAllMocks();
    geometry(false, [100, 110, 118, 130]);
    expect(letterAtoms(word("שלם", [100, 110, 118, 130]).live, 0, 0, 0)).toBeNull();
  });

  it("a word the plan keeps whole is not measured", () => {
    const spy = vi.spyOn(Range.prototype, "getClientRects");
    expect(letterAtoms(word("office", [100, 106, 110, 113, 116, 122, 128]).live, 0, 0, 0)).toBeNull(); // a ligature
    expect(letterAtoms(word("سلام", [100, 106, 110, 113, 120]).live, 0, 0, 0)).toBeNull(); // cursive
    expect(spy).not.toHaveBeenCalled();
  });

  it("a transformed word stays whole: its letters' boxes leave its line", () => {
    geometry(false, [100, 112, 119, 123], { dy: 3 });
    expect(letterAtoms(word().live, 0, 0, 0)).toBeNull();
  });

  it("measures within the read's budget: a word that doesn't fit waits, and costs nothing", () => {
    geometry();
    const spy = vi.spyOn(Range.prototype, "getClientRects");
    const budget: LetterBudget = { left: 2 };
    expect(letterAtoms(word().live, 0, 0, 0, budget)).toBe("later");
    expect(budget.left).toBe(2);
    expect(spy).not.toHaveBeenCalled();
    budget.left = 3;
    expect(letterAtoms(word().live, 0, 0, 0, budget)).toHaveLength(3);
    expect(budget.left).toBe(0);
  });
});
