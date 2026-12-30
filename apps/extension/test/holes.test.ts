// @vitest-environment happy-dom
// H2 follow-ups (architect, 2026-12-16): the observer runs only while an element hole
// is open; the 65th element hole is refused (`limit`, which props shows with the usual
// toast); after the site drops our sheet every grab is refused (`dropped`).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blockRef, MAX_HIDDEN_ELEMENTS } from "@webwiz/protocol";
import { createDocumentLayer, MAX_POOLED_HOLE_RECTS } from "@webwiz/render";
import { readPage, sourceOf, type GrabTarget, type Reading } from "@webwiz/adapters";
import { buildLevel } from "@webwiz/sim";
import { createHoles } from "../lib/holes";
import { expectNoHoleRules } from "./support/hole-rules";

const reading = {} as Reading;
const box = { x: 0, y: 0, w: 10, h: 10 };

/** Highlights aren't in happy-dom: a stand-in registry, enough for text holes. */
beforeEach(() => {
  vi.stubGlobal("Highlight", class extends Set<Range> {});
  vi.stubGlobal("CSS", { highlights: new Map() });
  vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([{ left: 0, top: 0, width: 30, height: 10 }] as unknown as DOMRectList);
});
afterEach(() => vi.restoreAllMocks());
afterEach(() => vi.unstubAllGlobals());

const setup = (images: number) => {
  document.body.replaceChildren();
  document.adoptedStyleSheets = [];
  const p = document.createElement("p");
  p.textContent = "Words to lift.";
  const imgs = Array.from({ length: images }, () => {
    const img = document.createElement("img");
    img.getBoundingClientRect = () => ({ left: 0, top: 0, width: 10, height: 10, right: 10, bottom: 10, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    return img;
  });
  document.body.append(p, ...imgs);
  const layer = createDocumentLayer(document, "webwiz-test");
  const holes = createHoles({ doc: document, win: window, layer });
  const image = (el: Element): GrabTarget => ({ kind: "image", el, box, anchor: { kind: "box", block: { i: 0, fp: 0, sec: 0 }, u: 0, v: 0 }, text: null }) as unknown as GrabTarget;
  const text: GrabTarget = { kind: "word", el: p, box, anchor: null, text: "Words" } as unknown as GrabTarget;
  return { holes, imgs, image, text, p, layer };
};

describe("holes (H2 follow-ups)", () => {
  it("undoes a failed sheet allocation before returning to the publisher", () => {
    const { holes, p, layer } = setup(0);
    const level = buildLevel({ platforms: [
      { x0: 0, x1: 30, y: 5, kind: "line", blockId: 0, charStart: 0, charEnd: 10 },
    ], solids: [], width: 100, height: 100, contentEmPx: 16 });
    holes.setLevel(level);
    const range = document.createRange();
    range.selectNodeContents(p);
    const open = () => holes.openText([range], [box]);
    const before = holes.pooledRemaining();
    vi.spyOn(CSSStyleSheet.prototype, "replaceSync").mockImplementationOnce(() => { throw new Error("sheet"); });
    expect(open).toThrow("sheet");
    expect(holes.status()).toMatchObject({ open: 0, sheet: false });
    expect(holes.pooledRemaining()).toBe(before);
    expect(level.piecesOf(level.platforms[0]!)).toEqual([[0,30]]);
    expect(CSS.highlights.size).toBe(0);
    expect(open()).not.toBeNull();
    holes.dispose();
    layer.destroy();
  });

  it("scopes an inline link to its parent paragraph", () => {
    const { holes, p, layer, text } = setup(0);
    const link = document.createElement("a");
    link.href = "/wiki/Toaster";
    link.textContent = "Words";
    p.replaceChildren(link);
    const level = buildLevel({ platforms: [p, document.body].map((el, blockId) => ({
      x0: 0, x1: 30, y: 5, kind: "line" as const, blockId, charStart: 0, charEnd: 5, source: sourceOf(el),
    })), solids: [{ ...box, blockId: -1, source: sourceOf(document.body) }], width: 100, height: 100, contentEmPx: 16 });
    holes.setLevel(level);
    const page = readPage(document.body);
    const target: GrabTarget = { ...text, kind: "link", el: link,
      anchor: { kind: "text", block: blockRef(page.blocks[0]!), offset: 0 } };
    expect(holes.open(target, page)).not.toBeNull();
    expect(level.piecesOf(level.platforms[0]!)).toEqual([]);
    expect(level.piecesOf(level.platforms[1]!)).toEqual([[0,30]]);
    expect(level.solidsIn(0,0,30,10)).toHaveLength(1);
    holes.dispose();
    layer.destroy();
  });

  it("observes the document only while an element hole is open", () => {
    const { holes, imgs, image, text } = setup(1);
    const t = holes.open(text, reading);
    expect(t).not.toBeNull();
    expect(holes.status()).toMatchObject({ text: 1, hidden: 0, sheet: true, observing: false });
    const e = holes.open(image(imgs[0]!), reading)!;
    expect(holes.status()).toMatchObject({ hidden: 1, observing: true });
    holes.close(e);
    expect(holes.status()).toMatchObject({ text: 1, hidden: 0, sheet: true, observing: false });
    holes.close(t!);
    // The sheet stays adopted, emptied, until teardown (P2 C2); the observer stops.
    expect(holes.status()).toMatchObject({ open: 0, sheet: true, observing: false });
    expectNoHoleRules();
    holes.dispose();
    expect(holes.status()).toMatchObject({ sheet: false });
  });

  it("an ordinary image grab scopes its collision hole to the source, including after rebuilding the level", () => {
    const { holes, imgs, image, layer } = setup(2);
    const makeLevel = () => buildLevel({ platforms: [{ x0: 0, x1: 10, y: 5, kind: "line", blockId: 0, charStart: 0, charEnd: 2 }],
      solids: imgs.map((img) => ({ ...box, blockId: -1, source: sourceOf(img) })),
      width: 100, height: 100, contentEmPx: 16 });
    const level = makeLevel();
    holes.setLevel(level);
    const id = holes.open(image(imgs[0]!), reading)!;
    expect(id).not.toBeNull();
    const verify = (l: ReturnType<typeof makeLevel>) => {
      expect(l.solidsIn(0,0,10,10).map((solid) => solid.source)).toEqual([sourceOf(imgs[1]!)]);
      expect(l.piecesOf(l.platforms[0]!)).toEqual([[0,10]]);
    };
    verify(level);
    const rebuilt = makeLevel();
    holes.setLevel(rebuilt);
    verify(rebuilt);
    holes.close(id);
    expect(rebuilt.solidsIn(0,0,10,10)).toHaveLength(2);
    holes.dispose();
    layer.destroy();
  });

  it("a measured text hole cuts only its own block, even across level rebuilds", () => {
    const { holes, p, layer } = setup(0);
    const range = document.createRange();
    range.selectNodeContents(p);
    const source = sourceOf(p)!;
    const makeLevel = () => buildLevel({ platforms: [
      { x0: 0, x1: 30, y: 5, kind: "line", blockId: 0, charStart: 0, charEnd: 10, source },
      { x0: 0, x1: 30, y: 5, kind: "line", blockId: 1, charStart: 0, charEnd: 10, source: sourceOf(document.body) },
      { x0: 0, x1: 30, y: 5, kind: "rule", blockId: -1, charStart: 0, charEnd: 0, source },
    ], solids: [{ x: 10, y: 0, w: 10, h: 10, blockId: -1, source }], width: 100, height: 100, contentEmPx: 16 });
    const first = makeLevel();
    holes.setLevel(first);
    const id = holes.openText([range], [{ x: 10, y: 0, w: 10, h: 10 }], source)!;
    const check = (level: ReturnType<typeof makeLevel>) => {
      expect(level.piecesOf(level.platforms[0]!)).toEqual([[0,10],[20,30]]);
      expect(level.piecesOf(level.platforms[1]!)).toEqual([[0,30]]);
      expect(level.piecesOf(level.platforms[2]!)).toEqual([[0,30]]);
      expect(level.solidsIn(0,0,30,10)).toHaveLength(1);
    };
    check(first);
    const rebuilt = makeLevel();
    holes.setLevel(rebuilt);
    check(rebuilt);
    holes.close(id);
    expect(rebuilt.piecesOf(rebuilt.platforms[0]!)).toEqual([[0,30]]);
    holes.dispose();
    layer.destroy();
  });

  it("reads pooled reflow without publishing hit geometry until the layout lane commits", () => {
    const { holes, p, layer } = setup(0);
    const range = document.createRange();
    range.selectNodeContents(p);
    const id = holes.openText([range], [{ x: 10, y: 10, w: 20, h: 5 }])!;
    const path = layer.root.querySelector("svg path")!;
    const original = path.getAttribute("d");
    vi.mocked(Range.prototype.getClientRects).mockReturnValue([
      { left: 40, top: 20, width: 30, height: 10 },
      { left: 10, top: 40, width: 12, height: 10 },
    ] as unknown as DOMRectList);
    const publish = holes.prepareRelayout();
    expect(path.getAttribute("d")).toBe(original);
    expect(holes.status().pooledRects).toBe(1);
    expect(holes.box(id)).toEqual({ x: 10, y: 10, w: 20, h: 5 });
    publish();
    expect(path.getAttribute("d")).not.toBe(original);
    expect(holes.status().pooledRects).toBe(2);
    expect(holes.contains(45, 25)).toBe(true);
    expect(holes.contains(25, 15)).toBe(false);
    holes.dispose();
    layer.destroy();
  });

  it("counts a revision whenever a hole opens, moves on reflow, or heals (a cached answer about holes can tell it's old)", () => {
    const { holes, p, layer } = setup(0);
    const range = document.createRange();
    range.selectNodeContents(p);
    const r0 = holes.revision();
    const id = holes.openText([range], [{ x: 10, y: 10, w: 20, h: 5 }])!;
    const r1 = holes.revision();
    expect(r1).toBeGreaterThan(r0);
    vi.mocked(Range.prototype.getClientRects).mockReturnValue([{ left: 40, top: 20, width: 30, height: 10 }] as unknown as DOMRectList);
    holes.prepareRelayout()();
    const r2 = holes.revision();
    expect(r2).toBeGreaterThan(r1);
    expect(holes.revision()).toBe(r2); // reading it changes nothing
    holes.close(id);
    expect(holes.revision()).toBeGreaterThan(r2);
    holes.dispose();
    layer.destroy();
  });

  it("reserves pooled rectangles before hiding text and restores them without changing ordinary catchers", () => {
    const { holes, p, text, layer } = setup(0);
    const regular = holes.open(text, reading)!;
    const range = document.createRange();
    range.selectNodeContents(p);
    const r = { x: 10, y: 10, w: 20, h: 5 };
    const piece = holes.openText([range], Array.from({ length: MAX_POOLED_HOLE_RECTS }, () => r))!;
    expect(holes.status()).toMatchObject({ open: 2, pooledHoles: 1, pooledRects: MAX_POOLED_HOLE_RECTS, pooledNodes: 2 });
    expect(holes.openText([range], [r])).toBeNull();
    expect(holes.status()).toMatchObject({ open: 2, pooledHoles: 1, refused: 1 });
    expect(layer.root.querySelectorAll(".catcher")).toHaveLength(1);
    holes.close(piece);
    expect(holes.status()).toMatchObject({ open: 1, pooledHoles: 0, pooledRects: 0, pooledNodes: 0 });
    expect(holes.pooledRemaining()).toBe(MAX_POOLED_HOLE_RECTS);
    holes.close(regular);
    holes.dispose();
    layer.destroy();
    expect(document.adoptedStyleSheets).toHaveLength(0);
  });

  it("keeps its sheet adopted when the last hole closes, emptied to the marker and the highlight rule, until dispose (P2 C2)", () => {
    // Taking an adopted sheet with a cascade layer out of the page's list restyles the
    // whole document (150 ms on United States, measured with no game), and putting it back
    // costs about half that. So the sheet goes in at the first hole and out at teardown.
    const { holes, imgs, image, layer } = setup(2);
    const a = holes.open(image(imgs[0]!), reading)!;
    const sheet = document.adoptedStyleSheets[0]!;
    expect(document.adoptedStyleSheets).toHaveLength(1);
    holes.close(a);
    expect(document.adoptedStyleSheets).toEqual([sheet]);
    expectNoHoleRules();
    expect(holes.status()).toMatchObject({ open: 0, hidden: 0, sheet: true, observing: false });
    const b = holes.open(image(imgs[1]!), reading)!;
    expect(document.adoptedStyleSheets).toEqual([sheet]);
    expect(holes.status()).toMatchObject({ hidden: 1, sheet: true, observing: true });
    holes.close(b);
    holes.dispose();
    layer.destroy();
    expect(document.adoptedStyleSheets).toHaveLength(0);
  });

  it("refuses the 65th element hole as `limit`", () => {
    const { holes, imgs, image } = setup(MAX_HIDDEN_ELEMENTS + 1);
    for (let i = 0; i < MAX_HIDDEN_ELEMENTS; i++) expect(holes.open(image(imgs[i]!), reading), `hole ${i + 1}`).not.toBeNull();
    const last = image(imgs[MAX_HIDDEN_ELEMENTS]!);
    expect(holes.refusal(last, reading)).toBe("limit");
    expect(holes.open(last, reading)).toBeNull();
    expect(holes.status()).toMatchObject({ hidden: MAX_HIDDEN_ELEMENTS, refused: 2 });
    holes.dispose();
    expect(document.adoptedStyleSheets).toHaveLength(0);
  });
});
