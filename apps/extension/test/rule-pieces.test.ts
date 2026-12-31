// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { sourceOf, structuralPath } from "@webwiz/adapters";
import { createDocumentLayer } from "@webwiz/render";
import { buildLevel } from "@webwiz/sim";
import { borderRulePaint, createHoles, ruleClip } from "../lib/holes";
import { measureRule, ruleSegments, ruleSegmentCount } from "../lib/rule-pieces";
import { isPaintSource, isRuleSource, sourceIntact } from "../lib/source";
import { measurePaint } from "../lib/paint-pieces";
import { createLedger } from "../lib/ledger";
import { expectNoHoleRules } from "./support/hole-rules";

afterEach(() => { vi.restoreAllMocks(); document.adoptedStyleSheets = []; document.body.replaceChildren(); });

describe("P3 standalone rule fragments", () => {
  it("a thick flat HR keeps solid geometry and yields exactly three paint fragments", () => {
    const hr = document.body.appendChild(document.createElement("hr"));
    vi.spyOn(hr, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 96, 12));
    const style = {
      visibility: "visible", opacity: "1", transform: "none", clipPath: "none",
      boxShadow: "none", filter: "none", borderRadius: "0px", borderImageSource: "none",
      borderLeftWidth: "0px", borderRightWidth: "0px", borderTopWidth: "0px", borderBottomWidth: "0px",
      backgroundImage: "none", backgroundClip: "border-box", backgroundColor: "rgb(100, 120, 130)", content: "normal",
    } as CSSStyleDeclaration;
    vi.spyOn(window, "getComputedStyle").mockReturnValue(style);
    const solid = { id: 0, x: 100, y: 200, w: 96, h: 12, blockId: -1, source: sourceOf(hr) };
    const atoms = measurePaint(hr, solid, 7, 16);
    expect(atoms.map((a) => a.box)).toEqual([100,132,164].map((x) => ({ x, y: 200, w: 32, h: 12 })));
    expect(atoms.every((a) => isPaintSource(a.source) && a.source.stroke && a.source.count === 3 && a.sourceSolid === solid.id)).toBe(true);
    vi.mocked(window.getComputedStyle).mockReturnValue({ ...style, backgroundImage: "linear-gradient(red, blue)" } as CSSStyleDeclaration);
    expect(measurePaint(hr, solid, 7, 16)).toEqual([]);
  });

  it("measures actual thickness, matches scanner identity, and keeps stable fractions across the live zone", () => {
    const hr = document.body.appendChild(document.createElement("hr"));
    vi.spyOn(hr, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 96, 2));
    const style = {
      visibility: "visible", opacity: "1", transform: "none", clipPath: "none", backgroundImage: "none",
      boxShadow: "none", filter: "none", borderRadius: "0px", borderLeftWidth: "0px", borderRightWidth: "0px",
      borderTopWidth: "0px", borderBottomWidth: "0px", backgroundColor: "rgb(100, 120, 130)", content: "normal",
    } as CSSStyleDeclaration;
    vi.spyOn(window, "getComputedStyle").mockReturnValue(style);
    const p = { id: 0, x0: 100, x1: 196, y: 200, kind: "rule" as const, blockId: -1, charStart: 0, charEnd: 0, source: sourceOf(hr) };
    const z = { x: 0, y: 100, w: 300, h: 200 };
    const all = measureRule(hr, p, z, 7, false, 16);
    expect(all).toHaveLength(4);
    expect(all.map((a) => a.box.h)).toEqual([2, 2, 2, 2]);
    expect(all.map((a) => Math.round(a.box.w))).toEqual([24, 24, 24, 24]);
    expect(all.every((a) => isRuleSource(a.source) && sourceIntact(a.source, 7))).toBe(true);
    expect(measureRule(hr, { ...p, x1: 220 }, z, 7, false, 16)).toEqual([]);
    expect(measureRule(hr, p, { ...z, x: 124, w: 48 }, 7, false, 16).map((a) => a.key)).toEqual(all.map((a) => a.key));
    // B1: as many segments as the length gives (about 24 px), 2 to 16.
    expect(ruleSegments({ x: 100, y: 200, w: 120, h: 2 }, z)).toHaveLength(5);
    expect([12, 40, 96, 240, 900].map(ruleSegmentCount)).toEqual([2, 2, 4, 10, 16]);
    const ledger = createLedger();
    expect(ledger.claim("held", [all[1]!.interval])).toBe(true);
    const changed = ruleSegments({ x: 100, y: 200, w: 120, h: 2 }, z);
    expect(ledger.ownerOf({ block: all[1]!.interval.block, start: changed[1]!.from, end: changed[1]!.to })).toBe("held");
    hr.remove();
    expect(sourceIntact(all[0]!.source, 7)).toBe(false);
  });

  it("measures only the painted bottom or top border, never the heading's text box", () => {
    const h = document.body.appendChild(document.createElement("h2"));
    h.textContent = "Keep this heading";
    vi.spyOn(h, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 96, 32));
    const style = {
      visibility: "visible", opacity: "1", transform: "none", clipPath: "none", boxShadow: "none",
      filter: "none", borderRadius: "0px", borderLeftWidth: "0px", borderRightWidth: "0px",
      borderTopWidth: "0px", borderBottomWidth: "2px", borderBottomStyle: "solid", borderImageSource: "none",
      borderBottomColor: "rgb(30, 40, 50)",
    } as CSSStyleDeclaration;
    vi.spyOn(window, "getComputedStyle").mockReturnValue(style);
    const p = { id: 0, x0: 100, x1: 196, y: 230, kind: "rule" as const, blockId: -1, charStart: 0, charEnd: 0, source: sourceOf(h) };
    const z = { x: 0, y: 100, w: 300, h: 200 };
    const atoms = measureRule(h, p, z, 7, false, 16);
    expect(atoms).toHaveLength(4);
    expect(atoms.every((a) => a.box.y === 230 && a.box.h === 2 && isRuleSource(a.source) && a.source.side === "bottom")).toBe(true);
    expect(measureRule(h, { ...p, y: 200 }, z, 7, false, 16)).toEqual([]);
    // A second side or dashed border is NOT approximated by a flat rectangle.
    vi.mocked(window.getComputedStyle).mockReturnValue({ ...style, borderTopWidth: "1px" } as CSSStyleDeclaration);
    expect(measureRule(h, p, z, 7, false, 16)).toEqual([]);
  });

  it("paints the border without clipping the element, and restores text, DOM and collision geometry", () => {
    const h = document.body.appendChild(document.createElement("h2"));
    h.textContent = "Keep this heading";
    const before = document.body.cloneNode(true);
    vi.spyOn(h, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 96, 32));
    const layer = createDocumentLayer(document, "border-test");
    const holes = createHoles({ doc: document, win: window, layer });
    const level = buildLevel({ platforms: [
      { x0: 100, x1: 196, y: 205, kind: "line", blockId: 0, charStart: 0, charEnd: 12 },
      { x0: 100, x1: 196, y: 230, kind: "rule", blockId: -1, charStart: 0, charEnd: 0, source: sourceOf(h) },
      { x0: 100, x1: 196, y: 230, kind: "line", blockId: 1, charStart: 0, charEnd: 6 },
      { x0: 100, x1: 196, y: 230, kind: "rule", blockId: -1, charStart: 0, charEnd: 0, source: sourceOf(document.body) },
    ], solids: [], width: 500, height: 500, contentEmPx: 16 });
    holes.setLevel(level);
    const a = { kind: "rule" as const, el: h, selector: structuralPath(document, h)!, from: 0, to: 0.333333, color: "rgb(30, 40, 50)", generation: 0, side: "bottom" as const, thickness: 2 };
    const b = { ...a, from: a.to, to: 0.666667 };
    const c = { ...a, from: b.to, to: 1 };
    const ids = [a,b,c].map((s) => holes.openRule(s, [{ x: 100 + 96 * s.from, y: 230, w: 96 * (s.to - s.from), h: 2 }])!);
    expect(ids.every((id) => id !== null)).toBe(true);
    expect(level.piecesOf(level.platforms[1]!)).toEqual([]);
    expect(level.piecesOf(level.platforms[0]!)).toEqual([[100,196]]);
    expect(level.piecesOf(level.platforms[2]!)).toEqual([[100,196]]);
    expect(level.piecesOf(level.platforms[3]!)).toEqual([[100,196]]);
    const css = [...document.adoptedStyleSheets[0]!.cssRules].map((v) => v.cssText).join("\n");
    expect(css).toContain("border-image");
    expect(css).not.toContain("clip-path");
    expect(borderRulePaint(a.selector, [a,b,c])).not.toContain(a.color);
    holes.close(ids[0]!);
    expect(borderRulePaint(a.selector, [b,c])).toContain(a.color);
    expect(level.piecesOf(level.platforms[1]!)?.[0]?.[1]).toBeCloseTo(132, 3);
    expect(document.body.isEqualNode(before)).toBe(true);
    holes.dispose();
    layer.destroy();
    expect(document.adoptedStyleSheets).toHaveLength(0);
    expect(document.body.isEqualNode(before)).toBe(true);
  });

  it("opens a real platform hole, clips only its owned fraction, refuses a duplicate, and restores byte-identical DOM", () => {
    const hr = document.body.appendChild(document.createElement("hr"));
    const before = document.body.cloneNode(true);
    vi.spyOn(hr, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 96, 2));
    const layer = createDocumentLayer(document, "rule-test");
    const holes = createHoles({ doc: document, win: window, layer });
    const level = buildLevel({ platforms: [{ x0: 100, x1: 196, y: 200, kind: "rule", blockId: -1, charStart: 0, charEnd: 0, source: sourceOf(hr) }], solids: [], width: 500, height: 500, contentEmPx: 16 });
    holes.setLevel(level);
    const a = { kind: "rule" as const, el: hr, selector: structuralPath(document, hr)!, from: 0.25, to: 0.5, color: "rgb(80, 90, 100)", generation: 0 };
    const r = { x: 124, y: 200, w: 24, h: 2 };
    const id = holes.openRule(a, [r])!;
    expect(id).not.toBeNull();
    expect(level.piecesOf(level.platforms[0]!)).toEqual([[100, 124], [148, 196]]);
    expect(holes.openRule(a, [r])).toBeNull();
    const css = [...document.adoptedStyleSheets[0]!.cssRules].map((v) => v.cssText).join("\n");
    expect(css).toContain("clip-path");
    expect(ruleClip(a.selector, [a])).toContain("25.00000% 100%, 25.00000% 0%, 50.00000% 0%");
    expect(document.body.isEqualNode(before)).toBe(true);
    const b = { ...a, from: 0.75, to: 1 };
    expect(holes.openRule(b, [{ x: 172, y: 200, w: 24, h: 2 }])).not.toBeNull();
    holes.close(id);
    expect(level.piecesOf(level.platforms[0]!)).toEqual([[100, 172]]);
    holes.close(2);
    expect(level.piecesOf(level.platforms[0]!)).toEqual([[100, 196]]);
    expectNoHoleRules();
    holes.dispose();
    layer.destroy();
    expect(document.body.isEqualNode(before)).toBe(true);
  });
});
