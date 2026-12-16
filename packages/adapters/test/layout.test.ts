// The layout scan's pure parts (extension doc, Section 5.5), on a fake text
// layout: per-line fragments of a text node, lines across nodes, and platforms
// per density preset with contiguous character ranges.
import type { TextSpan } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { blockPlatforms, boxSolids, rulesOf, clipToSolids, clipToSolidsAll, contrasts, drawnBy, geometryOf, parseColor, skews, uncovered, groupLines, isBlockLevel, mergeThinSolids, nodeFragments, visiblePlatforms, type Box, type Fragment, type StyleLike, type TextLayout } from "../src/index.js";

/** A monospace fake: each node's characters laid out 10 px wide, wrapping at given offsets. */
const fakeLayout = (nodes: Map<object, { text: string; x: number; y: number; breaks: number[]; collapsed?: number[] }>): TextLayout => {
  const lineOf = (n: { breaks: number[] }, k: number) => n.breaks.filter((b) => b <= k).length;
  const charBox = (node: object, k: number): Box | null => {
    const n = nodes.get(node);
    if (!n || k < 0 || k >= n.text.length) return null;
    if (n.collapsed?.includes(k)) return { left: 0, top: 0, right: 0, bottom: 0 }; // collapsed whitespace: an empty box
    const line = lineOf(n, k);
    const lineStart = line === 0 ? 0 : (n.breaks[line - 1] as number);
    const x = (line === 0 ? n.x : 0) + (k - lineStart) * 10;
    return { left: x, top: n.y + line * 20, right: x + 10, bottom: n.y + line * 20 + 16 };
  };
  return {
    charBox,
    contentBoxes: () => [],
    fragments: (node) => {
      const n = nodes.get(node);
      if (!n) return [];
      const bounds = [0, ...n.breaks, n.text.length];
      // Like a browser, a line's box spans its visible characters (collapsed whitespace has no box).
      return bounds.slice(0, -1).map((start, i) => {
        const visible = Array.from({ length: (bounds[i + 1] as number) - start }, (_, j) => charBox(node, start + j) as Box).filter((b) => b.right > b.left);
        const first = visible[0] as Box;
        return { left: first.left, top: first.top, right: Math.max(...visible.map((b) => b.right)), bottom: first.bottom };
      });
    },
  };
};

const identitySpan = (node: object, length: number, offset = 0): TextSpan<object> => ({
  node,
  norm: Uint32Array.from({ length: length + 1 }, (_, k) => k + offset),
});

describe("nodeFragments", () => {
  it("splits a wrapped text node into one fragment per line, with its characters", () => {
    const node = {};
    const layout = fakeLayout(new Map([[node, { text: "aaaa bbbb cccc", x: 0, y: 100, breaks: [5, 10] }]]));
    expect(nodeFragments(layout, identitySpan(node, 14))).toEqual([
      { box: { left: 0, top: 100, right: 50, bottom: 116 }, start: 0, end: 5 },
      { box: { left: 0, top: 120, right: 50, bottom: 136 }, start: 5, end: 10 },
      { box: { left: 0, top: 140, right: 40, bottom: 156 }, start: 10, end: 14 },
    ]);
  });

  it("ADR-027 section 2: with the text known, a line's box spans its ink: whitespace at its ends trimmed, a blank fragment dropped", () => {
    const node = {};
    const lines = { text: "aaaa bbbb  cccc", x: 0, y: 100, breaks: [5, 11] };
    const base = fakeLayout(new Map([[node, lines]]));
    const layout: TextLayout<object> = { ...base, text: () => lines.text };
    expect(nodeFragments(layout, identitySpan(node, 15)).map((f) => [f.box.left, f.box.right, f.start, f.end])).toEqual([
      [0, 40, 0, 5], // "aaaa " ends at the a, not the space
      [0, 40, 5, 11], // "bbbb  "
      [0, 40, 11, 15],
    ]);
    const blank = {};
    const spaces = { text: "aa   ", x: 0, y: 0, breaks: [2] };
    const two: TextLayout<object> = { ...fakeLayout(new Map([[blank, spaces]])), text: () => spaces.text };
    expect(nodeFragments(two, identitySpan(blank, 5)).map((f) => f.start)).toEqual([0]); // the all-space line has no ink
  });

  it("keeps every offset inside the span when the boxes outnumber the line starts", () => {
    const node = {};
    const box = (top: number): Box => ({ left: 0, top, right: 10, bottom: top + 16 });
    // Two characters on one line, but four boxes, the last two below every character.
    const layout: TextLayout<object> = {
      fragments: () => [box(0), box(0), box(40), box(60)],
      charBox: (_n, k) => (k < 2 ? box(0) : null),
      contentBoxes: () => [],
    };
    const fragments = nodeFragments(layout, identitySpan(node, 2));
    expect(fragments).toHaveLength(4);
    for (const f of fragments) {
      expect(Number.isInteger(f.start) && f.start >= 0 && f.start <= 2).toBe(true);
      expect(Number.isInteger(f.end) && f.end >= f.start && f.end <= 2).toBe(true);
    }
  });

  it("maps fragment boundaries through the span into normalized offsets", () => {
    const node = {};
    const layout = fakeLayout(new Map([[node, { text: "aaaa bbbb", x: 0, y: 0, breaks: [5] }]]));
    expect(nodeFragments(layout, identitySpan(node, 9, 100)).map((f) => [f.start, f.end])).toEqual([
      [100, 105],
      [105, 109],
    ]);
  });

  it("isn't fooled by collapsed whitespace, whose box is empty", () => {
    const node = {};
    const layout = fakeLayout(new Map([[node, { text: "aaaa   bbbb cccc", x: 0, y: 0, breaks: [7, 12], collapsed: [5, 6] }]]));
    expect(nodeFragments(layout, identitySpan(node, 16)).map((f) => [f.start, f.end])).toEqual([
      [0, 7],
      [7, 12],
      [12, 16],
    ]);
  });

  it("has no fragments for a node with no boxes (hidden, display: none)", () => {
    expect(nodeFragments(fakeLayout(new Map()), identitySpan({}, 4))).toEqual([]);
  });
});

describe("groupLines", () => {
  it("joins fragments of different nodes on the same line (bold, links) and orders lines top to bottom", () => {
    const lines = groupLines([
      { box: { left: 100, top: 120, right: 200, bottom: 136 }, start: 30, end: 40 },
      { box: { left: 0, top: 100, right: 60, bottom: 116 }, start: 0, end: 10 },
      { box: { left: 60, top: 99, right: 140, bottom: 117 }, start: 10, end: 20 }, // bold: a pixel taller
      { box: { left: 0, top: 120, right: 100, bottom: 136 }, start: 20, end: 30 },
    ]);
    expect(lines).toEqual([
      { x0: 0, x1: 140, top: 99, bottom: 117, start: 0, end: 20 },
      { x0: 0, x1: 200, top: 120, bottom: 136, start: 20, end: 40 },
    ]);
  });

  it("keeps subscripts and stacked super/subscripts (HCO₃⁻) on their line, at the text's top", () => {
    // Line spacing 26 px; the stacked "−" over "3" pokes 9 px above the line and reaches toward the next.
    const lines = groupLines([
      { box: { left: 0, top: 100, right: 300, bottom: 117 }, start: 0, end: 30 },
      { box: { left: 300, top: 106, right: 308, bottom: 121 }, start: 30, end: 31 }, // CO₂'s "2", dropped 6 px
      { box: { left: 308, top: 100, right: 500, bottom: 117 }, start: 31, end: 50 },
      { box: { left: 0, top: 126, right: 200, bottom: 143 }, start: 50, end: 70 }, // "… (HCO"
      { box: { left: 200, top: 117, right: 208, bottom: 132 }, start: 70, end: 71 }, // "−", stacked above
      { box: { left: 200, top: 131, right: 208, bottom: 146 }, start: 71, end: 72 }, // "3", below it
      { box: { left: 208, top: 126, right: 480, bottom: 143 }, start: 72, end: 99 },
      { box: { left: 0, top: 152, right: 100, bottom: 169 }, start: 99, end: 110 },
    ]);
    expect(lines.map((l) => [l.top, l.start, l.end])).toEqual([
      [100, 0, 50],
      [126, 50, 99],
      [152, 99, 110],
    ]);
  });
});

describe("groupLines on real-page shapes (week 4 fixtures)", () => {
  it("doesn't split a line at MathML: a denominator below and to the left, an exponent far above", () => {
    const lines = groupLines([
      { box: { left: 0, top: 100, right: 200, bottom: 117 }, start: 0, end: 20 },
      { box: { left: 200, top: 94, right: 220, bottom: 108 }, start: 20, end: 21, math: true }, // numerator
      { box: { left: 198, top: 115, right: 222, bottom: 130 }, start: 21, end: 22, math: true }, // denominator: its middle below the line
      { box: { left: 222, top: 72, right: 230, bottom: 86 }, start: 22, end: 23, math: true }, // an exponent raised far above
      { box: { left: 232, top: 100, right: 500, bottom: 117 }, start: 23, end: 50 },
      { box: { left: 0, top: 126, right: 300, bottom: 143 }, start: 50, end: 80 },
    ]);
    expect(lines.map((l) => [l.top, l.start, l.end])).toEqual([
      [100, 0, 50],
      [126, 50, 80],
    ]);
  });

  it("starts a new line at a formula that begins a wrapped line, and keeps the text height from text", () => {
    const lines = groupLines([
      { box: { left: 0, top: 100, right: 500, bottom: 118 }, start: 0, end: 50 },
      { box: { left: 0, top: 126, right: 600, bottom: 143 }, start: 50, end: 51, math: true }, // wider than the text so far
      { box: { left: 600, top: 126, right: 900, bottom: 143 }, start: 51, end: 80 },
    ]);
    expect(lines.map((l) => [l.top, l.start, l.end])).toEqual([
      [100, 0, 50],
      [126, 50, 80],
    ]);
  });

  it("keeps a formula's denominator on the line its numerator started", () => {
    const lines = groupLines([
      { box: { left: 0, top: 100, right: 500, bottom: 118 }, start: 0, end: 50 },
      { box: { left: 2, top: 120, right: 20, bottom: 134 }, start: 50, end: 51, math: true }, // numerator, starting line 2
      { box: { left: 0, top: 140, right: 22, bottom: 154 }, start: 51, end: 52, math: true }, // denominator: below and left
      { box: { left: 24, top: 128, right: 400, bottom: 145 }, start: 52, end: 80 },
    ]);
    expect(lines.map((l) => [l.top, l.start, l.end])).toEqual([
      [100, 0, 50],
      [128, 50, 80],
    ]);
  });

  it("starts a new line when the text continues in the next column, up or down", () => {
    const lines = groupLines([
      { box: { left: 0, top: 900, right: 380, bottom: 917 }, start: 0, end: 40 }, // the foot of column 1
      { box: { left: 420, top: 100, right: 800, bottom: 117 }, start: 40, end: 80 }, // the head of column 2
      { box: { left: 420, top: 126, right: 600, bottom: 143 }, start: 80, end: 99 },
    ]);
    expect(lines.map((l) => [l.x0, l.top, l.start, l.end])).toEqual([
      [0, 900, 0, 40],
      [420, 100, 40, 80],
      [420, 126, 80, 99],
    ]);
  });
});

describe("blockPlatforms", () => {
  const lines = [
    { x0: 0, x1: 500, top: 100, bottom: 116, start: 3, end: 40 },
    { x0: 0, x1: 480, top: 120, bottom: 136, start: 41, end: 80 },
    { x0: 0, x1: 200, top: 140, bottom: 156, start: 81, end: 98 },
  ];

  it("A and C: one line platform per line, characters contiguous from 0 to the block's length", () => {
    for (const density of ["A", "C"] as const) {
      expect(blockPlatforms(lines, { blockId: 4, textLength: 100, density, scrollX: 10, scrollY: 1000 })).toEqual([
        { x0: 10, x1: 510, y: 1100, blockId: 4, charStart: 0, charEnd: 41, kind: "line" },
        { x0: 10, x1: 490, y: 1120, blockId: 4, charStart: 41, charEnd: 81, kind: "line" },
        { x0: 10, x1: 210, y: 1140, blockId: 4, charStart: 81, charEnd: 100, kind: "line" },
      ]);
    }
  });

  it("B: one platform on the block's top edge, covering every character", () => {
    expect(blockPlatforms(lines, { blockId: 4, textLength: 100, density: "B", scrollX: 0, scrollY: 0 })).toEqual([
      { x0: 0, x1: 500, y: 100, blockId: 4, charStart: 0, charEnd: 100, kind: "block-top" },
    ]);
  });

  it("B: the top edge spans the first line only, so text wrapping beside a float doesn't put it under the float", () => {
    const besideFloat = [{ x0: 0, x1: 300, top: 100, bottom: 116, start: 0, end: 30 }, ...lines.slice(1)];
    expect(blockPlatforms(besideFloat, { blockId: 4, textLength: 100, density: "B", scrollX: 0, scrollY: 0 })).toEqual([
      { x0: 0, x1: 300, y: 100, blockId: 4, charStart: 0, charEnd: 100, kind: "block-top" },
    ]);
  });

  it("gives an invisible block no platforms", () => {
    expect(blockPlatforms([], { blockId: 1, textLength: 10, density: "A", scrollX: 0, scrollY: 0 })).toEqual([]);
  });
});

describe("clipToSolids", () => {
  const p = { x0: 0, x1: 700, y: 500, blockId: 2, charStart: 0, charEnd: 50, kind: "block-top" as const };
  const solid = (x: number, w: number, y = 400, h = 300) => ({ x, y, w, h, blockId: -1 });

  it("keeps a platform no solid crosses", () => {
    expect(clipToSolids(p, [solid(0, 700, 600, 50), solid(800, 100)])).toEqual(p);
  });

  it("cuts a platform where a float covers part of it, keeping the widest piece", () => {
    expect(clipToSolids(p, [solid(450, 250)])).toEqual({ ...p, x0: 0, x1: 450 });
    expect(clipToSolids(p, [solid(100, 100), solid(600, 100)])).toEqual({ ...p, x0: 200, x1: 600 });
  });

  it("drops a platform a solid covers whole", () => {
    expect(clipToSolids(p, [solid(-10, 720)])).toBeNull();
  });
});

describe("visible surfaces (S1 round 1, ruling 1)", () => {
  const style = (o: Partial<StyleLike> = {}): StyleLike => ({
    display: "block", visibility: "visible", backgroundColor: "rgba(0, 0, 0, 0)", backgroundImage: "none",
    borderTopStyle: "none", borderRightStyle: "none", borderBottomStyle: "none", borderLeftStyle: "none",
    borderTopWidth: "0px", borderRightWidth: "0px", borderBottomWidth: "0px", borderLeftWidth: "0px",
    borderTopColor: "rgb(0, 0, 0)", borderRightColor: "rgb(0, 0, 0)", borderBottomColor: "rgb(0, 0, 0)", borderLeftColor: "rgb(0, 0, 0)",
    ...o,
  });
  const WHITE = parseColor("rgb(255, 255, 255)");
  const border = { borderTopStyle: "solid", borderTopWidth: "1px", borderBottomStyle: "solid", borderBottomWidth: "2px", borderLeftStyle: "solid", borderLeftWidth: "1px", borderRightStyle: "solid", borderRightWidth: "1px" };

  it("uses visible surfaces for preset A and tags for B and C", () => {
    expect([geometryOf("A"), geometryOf("B"), geometryOf("C")]).toEqual(["visible", "semantic", "semantic"]);
  });

  it("reads what a block-level box draws: a background unlike the page's, and visible border sides", () => {
    expect(drawnBy(style(), WHITE)).toEqual({ background: false, top: 0, right: 0, bottom: 0, left: 0 });
    expect(drawnBy(style({ backgroundColor: "rgb(255, 255, 255)" }), WHITE)?.background).toBe(false);
    expect(drawnBy(style({ backgroundColor: "rgb(248, 249, 250)" }), WHITE)?.background).toBe(true);
    expect(drawnBy(style({ backgroundImage: "url(x.png)" }), WHITE)?.background).toBe(true);
    expect(drawnBy(style(border), WHITE)).toMatchObject({ top: 1, bottom: 2, left: 1, right: 1 });
    expect(drawnBy(style({ ...border, borderTopColor: "rgba(0, 0, 0, 0)", borderLeftStyle: "hidden" }), WHITE)).toMatchObject({ top: 0, left: 0 });
  });

  it("ADR-027 section 2: a background or border counts only where it contrasts with what's behind it", () => {
    const GREY = parseColor("rgb(234, 236, 240)");
    // White on white draws nothing; the same white box on a grey panel does.
    expect(drawnBy(style({ backgroundColor: "rgb(255, 255, 255)" }), WHITE)?.background).toBe(false);
    expect(drawnBy(style({ backgroundColor: "rgb(255, 255, 255)" }), GREY)?.background).toBe(true);
    // Alpha 0.1 or under draws nothing, whatever the color.
    expect(drawnBy(style({ backgroundColor: "rgba(0, 0, 0, 0.1)" }), WHITE)?.background).toBe(false);
    expect(drawnBy(style({ backgroundColor: "rgba(0, 0, 0, 0.2)" }), WHITE)?.background).toBe(true);
    // A border the color of the box's own background, or of what's behind it, draws nothing; dark on white does.
    const dark = { ...border, borderTopColor: "rgb(162, 169, 177)", borderRightColor: "rgb(162, 169, 177)", borderBottomColor: "rgb(162, 169, 177)", borderLeftColor: "rgb(162, 169, 177)" };
    expect(drawnBy(style(dark), WHITE)).toMatchObject({ top: 1, bottom: 2 });
    expect(drawnBy(style({ ...dark, borderTopColor: "rgb(255, 255, 255)" }), WHITE)).toMatchObject({ top: 0 });
    expect(drawnBy(style({ ...dark, backgroundColor: "rgb(162, 169, 177)" }), WHITE)).toMatchObject({ top: 0, background: true });
    expect(contrasts(parseColor("rgb(248, 249, 250)"), WHITE)).toBe(true); // #f8f9fa on white: the infobox grey shows
    expect(contrasts(parseColor("rgb(254, 254, 254)"), WHITE)).toBe(false);
  });

  it("ADR-027 section 2: a rotation or skew marks a surface; a translation or scale doesn't", () => {
    expect(skews("none")).toBe(false);
    expect(skews("matrix(1, 0, 0, 1, 20, 30)")).toBe(false);
    expect(skews("matrix(2, 0, 0, 0.5, 0, 0)")).toBe(false);
    expect(skews("matrix(0.866025, 0.5, -0.5, 0.866025, 0, 0)")).toBe(true);
    expect(skews("matrix(1, 0, 0.3, 1, 0, 0)")).toBe(true);
    expect(skews("matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 5, 0, 1)")).toBe(false);
    expect(skews("matrix3d(0.9, 0.4, 0, 0, -0.4, 0.9, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)")).toBe(true);
  });

  it("ADR-027 section 2: surfaces fully under a cover are dropped, the rest kept, and the covers go on the level", () => {
    const input = {
      platforms: [{ x0: 10, x1: 100, y: 20, blockId: 0, charStart: 0, charEnd: 5, kind: "line" as const }, { x0: 10, x1: 400, y: 20, blockId: 1, charStart: 0, charEnd: 5, kind: "line" as const }],
      solids: [{ x: 20, y: 5, w: 50, h: 30, blockId: -1 }, { x: 20, y: 5, w: 50, h: 300, blockId: -1 }],
      width: 1000, height: 1000, contentEmPx: 14,
    };
    const cover = { x: 0, y: 0, w: 300, h: 50 };
    const out = uncovered(input, [cover]);
    expect(out.platforms.map((p) => p.blockId)).toEqual([1]);
    expect(out.solids.map((s) => s.h)).toEqual([300]);
    expect(out.covers).toEqual([cover]);
    expect(uncovered(input, [])).toBe(input);
  });

  it("reads nothing from inline, hidden or undisplayed boxes", () => {
    for (const display of ["inline", "inline-block", "none", "contents"]) expect(drawnBy(style({ ...border, display }), WHITE)).toBeNull();
    expect(drawnBy(style({ ...border, visibility: "hidden" }), WHITE)).toBeNull();
    expect(isBlockLevel("table-cell")).toBe(true);
  });

  it("makes a drawn box around no text a solid, and a border around text thin solids per side", () => {
    const r = { left: 10, top: 20, right: 110, bottom: 70 };
    const drawn = { background: true, top: 1, right: 0, bottom: 2, left: 0 };
    expect(boxSolids(r, drawn, false)).toEqual([{ x: 10, y: 20, w: 100, h: 50, blockId: -1 }]);
    expect(boxSolids(r, drawn, true)).toEqual([
      { x: 10, y: 20, w: 100, h: 1, blockId: -1 },
      { x: 10, y: 68, w: 100, h: 2, blockId: -1 },
    ]);
    expect(boxSolids(r, { background: true, top: 0, right: 0, bottom: 0, left: 0 }, true)).toEqual([]); // a background behind text: walk on the text
    expect(boxSolids(r, { background: false, top: 0, right: 0, bottom: 0, left: 0 }, false)).toEqual([]);
  });

  it("joins thin solids that continue one another and drops duplicates", () => {
    const merged = mergeThinSolids([
      { x: 0, y: 10, w: 50, h: 1, blockId: -1 },
      { x: 50, y: 10, w: 50, h: 1, blockId: -1 },
      { x: 0, y: 10, w: 50, h: 1, blockId: -1 },
      { x: 200, y: 10, w: 50, h: 1, blockId: -1 },
      { x: 5, y: 0, w: 1, h: 40, blockId: -1 },
      { x: 5, y: 40, w: 1, h: 40, blockId: -1 },
      { x: 300, y: 300, w: 80, h: 60, blockId: -1 },
    ]);
    expect(merged).toEqual([
      { x: 300, y: 300, w: 80, h: 60, blockId: -1 },
      { x: 0, y: 10, w: 100, h: 1, blockId: -1 },
      { x: 200, y: 10, w: 50, h: 1, blockId: -1 },
      { x: 5, y: 0, w: 1, h: 80, blockId: -1 },
    ]);
  });

  it("keeps both sides of a line an inline image cuts, dropping slivers", () => {
    const p = { x0: 0, x1: 700, y: 500, blockId: 3, charStart: 0, charEnd: 40, kind: "line" as const };
    expect(clipToSolidsAll(p, [{ x: 300, y: 490, w: 20, h: 20, blockId: -1 }]).map((q) => [q.x0, q.x1])).toEqual([[0, 300], [320, 700]]);
    expect(clipToSolidsAll(p, [{ x: 2, y: 490, w: 600, h: 20, blockId: -1 }]).map((q) => [q.x0, q.x1])).toEqual([[602, 700]]);
  });
});

describe("visible line surfaces (S1 round 1, ruling 1)", () => {
  const f = (left: number, right: number, start: number, end: number, top = 100): Fragment => ({ box: { left, right, top, bottom: top + 16 }, start, end });
  const o = { blockId: 2, textLength: 30, density: "A" as const, scrollX: 0, scrollY: 1000 };

  it("splits a line where its text has a gap, each surface ending where its text ends", () => {
    // A table row: "Inventor" in one cell, "Frank Shailor" in the next, 40 px apart.
    const parts = [f(10, 80, 0, 9), f(120, 230, 9, 22, 102)];
    const out = visiblePlatforms(groupLines(parts), parts, o);
    expect(out.map((p) => [p.x0, p.x1, p.y, p.charStart, p.charEnd])).toEqual([[10, 80, 1100, 0, 9], [120, 230, 1102, 9, 30]]);
  });

  it("bridges a gap narrower than the line's height (an external-link icon, a citation marker)", () => {
    const parts = [f(10, 80, 0, 9), f(94.4, 150, 9, 18)];
    const out = visiblePlatforms(groupLines(parts), parts, o);
    expect(out.map((p) => [p.x0, p.x1, p.charStart, p.charEnd])).toEqual([[10, 150, 0, 30]]);
  });

  it("keeps a line whose fragments touch as one surface", () => {
    const parts = [f(10, 80, 0, 9), f(81, 150, 9, 18), f(10, 90, 18, 30, 120)];
    const out = visiblePlatforms(groupLines(parts), parts, o);
    expect(out.map((p) => [p.x0, p.x1, p.charStart, p.charEnd])).toEqual([[10, 150, 0, 18], [10, 90, 18, 30]]);
  });
});

describe("visible line surfaces between table cells", () => {
  it("splits a row's label and value even when they nearly touch", () => {
    const f = (left: number, right: number, start: number, end: number, cell: number): Fragment => ({ box: { left, right, top: 100, bottom: 116 }, start, end, cell });
    const parts = [f(10, 806, 0, 12, 1), f(811, 900, 12, 19, 2)];
    const out = visiblePlatforms(groupLines(parts), parts, { blockId: 0, textLength: 19, density: "A", scrollX: 0, scrollY: 0 });
    expect(out.map((p) => [p.x0, p.x1, p.charStart, p.charEnd])).toEqual([[10, 806, 0, 12], [811, 900, 12, 19]]);
  });
});

describe("rulesOf (ADR-023, decision 4)", () => {
  it("turns thin horizontal lines into one-way rule platforms; thick boxes and vertical lines stay solids", () => {
    const hr = { x: 10, y: 300, w: 600, h: 1, blockId: -1 };
    const border = { x: 0, y: 500, w: 400, h: 4, blockId: -1 };
    const thick = { x: 0, y: 700, w: 400, h: 5, blockId: -1 };
    const side = { x: 0, y: 500, w: 1, h: 200, blockId: -1 };
    const image = { x: 50, y: 900, w: 200, h: 150, blockId: -1 };
    const { platforms, solids } = rulesOf([hr, border, thick, side, image]);
    expect(platforms).toEqual([
      { x0: 10, x1: 610, y: 300, blockId: -1, charStart: 0, charEnd: 0, kind: "rule" },
      { x0: 0, x1: 400, y: 500, blockId: -1, charStart: 0, charEnd: 0, kind: "rule" },
    ]);
    expect(solids).toEqual([thick, side, image]);
  });
});
