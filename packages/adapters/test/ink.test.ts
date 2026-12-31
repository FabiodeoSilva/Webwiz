// Ink, not the font's box (Section 5.5, amended): a run at least minPx tall is measured once,
// on its own text, and its surface sits on its ink; body text keeps its rect.
import { describe, expect, it } from "vitest";
import { applyTransform, createInk, visiblePlatforms, groupLines, type Fragment, type InkFont, type InkMeasure } from "../src/index.js";

/** Georgia-like metrics at `size` px: ascent 0.917 em, descent 0.219 em; caps 0.69 em, x-height 0.48 em, descenders 0.22 em. */
const metricsOf = (size: number, text: string) => {
  const caps = /[A-Z0-9]/.test(text), asc = /[bdfhklt]/.test(text), desc = /[gjpqy]/.test(text);
  const ink = caps || asc ? 0.69 : /[a-z]/.test(text) ? 0.48 : 0;
  return { fontAscent: 0.917 * size, fontDescent: 0.219 * size, inkAscent: ink * size, inkDescent: desc ? 0.21 * size : 0.01 * size };
};
const fake = (o: { size: number; ready?: boolean; transform?: InkFont["transform"] }) => {
  const calls = { font: 0, measure: 0 };
  const m: InkMeasure = {
    fontOf: () => { calls.font++; return { font: `800 ${o.size}px Georgia`, transform: o.transform ?? "none", smallCaps: false }; },
    ready: () => o.ready ?? true,
    measure: (_f, t) => { calls.measure++; return metricsOf(o.size, t); },
  };
  return { m, calls };
};
const el = (): Element => ({}) as Element;
const height = (size: number) => 0.917 * size + 0.219 * size;

describe("ink trims (Section 5.5, amended)", () => {
  it("a 150 px STONE moves its top down to its capitals, within 3 px above them, never below", () => {
    const { m } = fake({ size: 150 });
    const t = createInk(m, { minPx: 24 }).trim(el(), "STONE", height(150))!;
    const inkTop = (0.917 - 0.69) * 150; // 34 px of air above the capitals
    expect(t.top).toBeLessThanOrEqual(inkTop);
    expect(inkTop - t.top).toBeLessThanOrEqual(3);
    expect(t.bottom).toBeGreaterThan(25); // no descenders: the bottom comes up too
  });

  it("body text keeps its rect: a run under minPx isn't measured, nor its font read", () => {
    const { m, calls } = fake({ size: 16 });
    expect(createInk(m, { minPx: 24 }).trim(el(), "STONE", height(16))).toBeNull();
    expect(calls).toEqual({ font: 0, measure: 0 });
  });

  it("the tallest class of letter in the run decides: lowercase with ascenders sits like capitals, x-height lower", () => {
    const { m } = fake({ size: 100 });
    const ink = createInk(m, { minPx: 24 });
    const tall = ink.trim(el(), "Stone", height(100))!.top;
    const low = ink.trim(el(), "one", height(100))!.top;
    expect(low).toBeGreaterThan(tall + 15); // "one" has only x-height letters
  });

  it("text-transform is applied before measuring", () => {
    const { m } = fake({ size: 100, transform: "uppercase" });
    const ink = createInk(m, { minPx: 24 });
    expect(ink.trim(el(), "one", height(100))!.top).toBe(createInk(fake({ size: 100 }).m, { minPx: 24 }).trim(el(), "ONE", height(100))!.top);
    expect(applyTransform("the great library", "capitalize")).toBe("The Great Library");
  });

  it("one font read per element, one measure per font and string; the cap of runs per scan keeps the rest on their rects", () => {
    const { m, calls } = fake({ size: 60 });
    const ink = createInk(m, { minPx: 24, maxRuns: 2 });
    const a = el();
    for (let i = 0; i < 3; i++) ink.trim(a, "STONE", height(60));
    expect(calls).toEqual({ font: 1, measure: 1 });
    expect(ink.reads()).toBe(1);
    expect(ink.trim(a, "WALL", height(60))).not.toBeNull();
    expect(ink.trim(a, "DOOR", height(60))).toBeNull(); // the third run: past the cap
    expect(ink.trim(a, "STONE", height(60))).not.toBeNull(); // measured already: no run spent
    ink.reset();
    expect(ink.trim(a, "DOOR", height(60))).not.toBeNull();
  });

  it("keeps the rect when the font isn't loaded, when there is no ink, or when the rect isn't the font's box", () => {
    expect(createInk(fake({ size: 60, ready: false }).m, { minPx: 24 }).trim(el(), "STONE", height(60))).toBeNull();
    expect(createInk(fake({ size: 60 }).m, { minPx: 24 }).trim(el(), "   ", height(60))).toBeNull();
    expect(createInk(fake({ size: 60 }).m, { minPx: 24 }).trim(el(), "STONE", height(60) + 20)).toBeNull();
  });

  it("safe cases only (followup triage ruling 4): the rect must be the font's box within 2%, so a scaled run keeps its rect", () => {
    const ink = createInk(fake({ size: 150 }).m, { minPx: 24 });
    const h = height(150);
    expect(ink.trim(el(), "STONE", h * 1.015)).not.toBeNull();
    expect(ink.trim(el(), "STONE", h * 0.985)).not.toBeNull();
    expect(ink.trim(el(), "STONE", h * 1.03)).toBeNull();
    expect(ink.trim(el(), "STONE", h * 0.5)).toBeNull(); // scaleY 0.5
    expect(ink.trim(el(), "STONE", h * 1.5)).toBeNull(); // scaleY 1.5
  });

  it("a vertical writing mode keeps the rect", () => {
    const { m } = fake({ size: 150 });
    const vertical: InkMeasure = { ...m, fontOf: (e) => ({ ...m.fontOf(e)!, vertical: true }) };
    expect(createInk(vertical, { minPx: 24 }).trim(el(), "STONE", height(150))).toBeNull();
  });

  it("a line's surface sits at its widest run's ink; lines without ink keep their rect's top", () => {
    const f = (left: number, right: number, top: number, start: number, inkTop?: number): Fragment => ({ box: { left, right, top, bottom: top + 170 }, start, end: start + 5, ...(inkTop !== undefined ? { inkTop } : {}) });
    const opts = { blockId: 0, textLength: 10, density: "A" as const, scrollX: 0, scrollY: 0 };
    const one = [f(0, 400, 100, 0, 134)];
    expect(visiblePlatforms(groupLines(one), one, opts)[0]!.y).toBe(134);
    const plain = [f(0, 400, 100, 0)];
    expect(visiblePlatforms(groupLines(plain), plain, opts)[0]!.y).toBe(100);
    const split = [f(0, 100, 100, 0, 134), f(400, 500, 100, 5, 140)];
    expect(visiblePlatforms(groupLines(split), split, opts).map((p) => p.y)).toEqual([134, 140]);
  });
});
