import { describe, expect, it } from "vitest";
import { planDebrisSurface, type DebrisAtom } from "@webwiz/render";
import { commitDebrisPaint, rasterDebris } from "../lib/debris-routing";

const surface = planDebrisSurface({ x: 0, y: 900, width: 800, height: 600, dpr: 2 });
const word: DebrisAtom = {
  id: "block:0:1", x: 80, y: 1000, w: 40, h: 16, angle: 0, text: "wizard",
  style: { family: "sans-serif", sizePx: 14, weight: 400, italic: false, color: "#123456" },
};

describe("candidate hybrid paint routing", () => {
  it("only rasterizes a fully covered moving simple word", () => {
    expect(rasterDebris(word, "flying", surface)).toBe(true);
    for (const phase of ["carried", "resting", "reaching", "healing", "settling"]) expect(rasterDebris(word, phase, surface)).toBe(false);
    expect(rasterDebris(word, "flying", null)).toBe(false); // pause/park/hidden
    expect(rasterDebris(null, "flying", surface)).toBe(false);
  });
  it("keeps complex typography selectable from native text, never silently approximated", () => {
    for (const text of ["a-b", "école", "ไทย", "字", "👨‍👩‍👧‍👦", "العربية"]) expect(rasterDebris({ ...word, text }, "flying", surface)).toBe(false);
    expect(rasterDebris({ ...word, style: { ...word.style, dir: "rtl" } }, "flying", surface)).toBe(false);
  });
  it("does not retire native paint until a complete canvas draw succeeds", () => {
    let removed = 0;
    const a: { view: { destroy(): void } | null } = { view: { destroy: () => { removed++; } } };
    const b: { view: { destroy(): void } | null } = { view: { destroy: () => { removed++; } } };
    expect(() => commitDebrisPaint(2, () => { throw new Error("lost context"); }, [a, b])).toThrow();
    expect(() => commitDebrisPaint(2, () => ({ drawn: 1 }), [a, b])).toThrow();
    expect(removed).toBe(0);
    expect(commitDebrisPaint(2, () => ({ drawn: 2 }), [a, b])).toEqual({ drawn: 2 });
    expect(removed).toBe(2);
    expect([a.view, b.view]).toEqual([null, null]);
  });
  it("keeps everything outside or crossing the cached canvas region on its DOM view", () => {
    expect(rasterDebris({ ...word, y: 100000 }, "flying", surface)).toBe(false);
    const edge = { ...word, x: surface.x + 5, w: 4, h: 40 };
    expect(rasterDebris(edge, "flying", surface)).toBe(true);
    expect(rasterDebris({ ...edge, angle: Math.PI / 2 }, "flying", surface)).toBe(false);
    expect(rasterDebris(word, "flying", planDebrisSurface({ x: 0, y: 100000, width: 800, height: 600, dpr: 2 }))).toBe(false);
  });
});
