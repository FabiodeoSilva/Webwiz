// P3 A1 step 2: the page's attached words as one compact record (lib/pieces/matter-index.ts).
import { describe, expect, it } from "vitest";
import { createMatterIndex, WORD_BYTES } from "../lib/pieces/matter-index";

const word = (line: number, i: number) => ({ x: 10 + i * 50, y: line * 20, w: 40, h: 16, block: line % 7, start: i * 6, end: i * 6 + 5 });

describe("the matter index (P3 A1)", () => {
  it("keeps every word of a line, and gives back those whose box lies in a box", () => {
    const m = createMatterIndex();
    m.addLine(3, [word(3, 0), word(3, 1), word(3, 2)]);
    m.addLine(4, []);
    expect(m.hasLine(3) && m.hasLine(4) && !m.hasLine(5)).toBe(true);
    expect(m.words()).toBe(3);
    expect(m.lines()).toBe(2);
    const inside = m.wordsOn(3, { x: 50, y: 0, w: 120, h: 100 });
    expect(inside).toEqual([{ ...word(3, 1), line: 3 }, { ...word(3, 2), line: 3 }].map((w) => ({ ...w, x: Math.fround(w.x), y: Math.fround(w.y), w: Math.fround(w.w), h: Math.fround(w.h) })));
    expect(m.wordsOn(4, { x: 0, y: 0, w: 1e6, h: 1e6 })).toEqual([]);
    expect(m.wordsOn(9, { x: 0, y: 0, w: 1e6, h: 1e6 })).toEqual([]);
  });

  it("a line is recorded once", () => {
    const m = createMatterIndex();
    m.addLine(1, [word(1, 0)]);
    m.addLine(1, [word(1, 0), word(1, 1)]);
    expect(m.words()).toBe(1);
  });

  it("costs 32 bytes a word once sealed, plus its lines, whatever the growth was", () => {
    const m = createMatterIndex();
    for (let line = 0; line < 2000; line++) m.addLine(line, Array.from({ length: 12 }, (_, i) => word(line, i)));
    m.seal();
    expect(WORD_BYTES).toBe(32);
    expect(m.bytes()).toBe(24_000 * WORD_BYTES + 2000 * 12);
    // Still readable after sealing, and nothing more can be added.
    expect(m.wordsOn(1999, { x: 0, y: 0, w: 1e6, h: 1e6 })).toHaveLength(12);
    expect(() => m.addLine(5000, [word(5000, 0)])).toThrow();
  });

  it("clear forgets everything", () => {
    const m = createMatterIndex();
    m.addLine(1, [word(1, 0)]);
    m.seal();
    m.clear();
    expect(m.words() + m.lines()).toBe(0);
    m.addLine(1, [word(1, 0)]);
    expect(m.words()).toBe(1);
  });
});
