// @vitest-environment happy-dom
// H2 follow-ups (architect, 2026-12-16): the observer runs only while an element hole
// is open; the 65th element hole is refused (`limit`, which props shows with the usual
// toast); after the site drops our sheet every grab is refused (`dropped`).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_HIDDEN_ELEMENTS } from "@webwiz/protocol";
import { createDocumentLayer } from "@webwiz/render";
import type { GrabTarget, Reading } from "@webwiz/adapters";
import { buildLevel } from "@webwiz/sim";
import { createHoles } from "../lib/holes";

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
  return { holes, imgs, image, text, layer };
};

describe("holes (H2 follow-ups)", () => {
  it("observes the document only while an element hole is open", () => {
    const { holes, imgs, image, text } = setup(1);
    const t = holes.open(text, reading, holes.reserve(text, reading)!);
    expect(t).not.toBeNull();
    expect(holes.status()).toMatchObject({ text: 1, hidden: 0, sheet: true, observing: false });
    const e = holes.open(image(imgs[0]!), reading, holes.reserve(image(imgs[0]!), reading)!)!;
    expect(holes.status()).toMatchObject({ hidden: 1, observing: true });
    holes.close(e);
    expect(holes.status()).toMatchObject({ text: 1, hidden: 0, sheet: true, observing: false });
    holes.close(t!);
    expect(holes.status()).toMatchObject({ open: 0, sheet: false, observing: false });
  });

  it("reserves a source exactly once and releases it on rejection", () => {
    const { holes, text } = setup(0);
    const first = holes.reserve(text, reading)!;
    expect(first).not.toBeNull();
    expect(holes.reserve(text, reading)).toBeNull();
    holes.release(first);
    const second = holes.reserve(text, reading)!;
    const id = holes.open(text, reading, second)!;
    expect(id).not.toBeNull();
    expect(holes.reserve(text, reading)).toBeNull();
    expect(holes.open(text, reading, second)).toBeNull();
    holes.close(id);
    expect(holes.reserve(text, reading)).not.toBeNull();
    holes.dispose();
  });

  it("rejects a changed text source even if the range points to the same element", () => {
    const { holes, text } = setup(0);
    const id = holes.reserve(text, reading)!;
    text.el.textContent = "Different";
    expect(holes.open(text, reading, id)).toBeNull();
    expect(holes.status().open).toBe(0);
    holes.dispose();
  });

  it("refuses the 65th element hole as `limit`", () => {
    const { holes, imgs, image } = setup(MAX_HIDDEN_ELEMENTS + 1);
    for (let i = 0; i < MAX_HIDDEN_ELEMENTS; i++) expect(holes.open(image(imgs[i]!), reading, holes.reserve(image(imgs[i]!), reading)!), `hole ${i + 1}`).not.toBeNull();
    const last = image(imgs[MAX_HIDDEN_ELEMENTS]!);
    expect(holes.refusal(last, reading)).toBe("limit");
    expect(holes.reserve(last, reading)).toBeNull();
    expect(holes.status()).toMatchObject({ hidden: MAX_HIDDEN_ELEMENTS, refused: 2 });
    holes.dispose();
    expect(document.adoptedStyleSheets).toHaveLength(0);
  });
});

describe("P3 strip masking", () => {
  it("cuts only the claimed span, keeps adjacent paint, and restores without DOM edits", () => {
    const { holes, text, layer } = setup(0);
    const before = new XMLSerializer().serializeToString(document.body);
    const whole = { x: 0, y: 100, w: 96, h: 1 };
    const level = buildLevel({ platforms: [
      { x0: 0, x1: 96, y: 100, kind: "rule", blockId: -1, charStart: 0, charEnd: 0, thickness: 1 },
      { x0: 0, x1: 96, y: 100, kind: "line", blockId: 0, charStart: 0, charEnd: 4 },
    ], solids: [], width: 500, height: 500, contentEmPx: 16 });
    holes.setLevel(level);
    const chunk = (index: number) => ({ el: text.el, side: "bottom" as const, whole, index, color: "rgb(0, 0, 0)", box: { x: index * 24, y: 100, w: 24, h: 1 } });
    const a = holes.openStrip(chunk(1), 0)!;
    expect(a).not.toBeNull();
    expect(holes.openStrip(chunk(1), 0)).toBeNull();
    expect(level.piecesOf(level.platforms[0]!)).toEqual([[0, 24], [48, 96]]);
    expect(level.piecesOf(level.platforms[1]!)).toEqual([[0, 96]]);
    expect([...layer.root.querySelectorAll(".prop")].length).toBe(2);
    expect(holes.refusal(text, reading)).toBeNull(); // border is not its text
    const b = holes.openStrip(chunk(2), 0)!;
    expect(b).not.toBeNull();
    expect(level.piecesOf(level.platforms[0]!)).toEqual([[0, 24], [72, 96]]);
    expect([...document.adoptedStyleSheets[0]!.cssRules].filter(r => r.cssText.includes("border-bottom-color"))).toHaveLength(1);
    expect(new XMLSerializer().serializeToString(document.body)).toBe(before);
    holes.close(a);
    holes.close(b);
    expect(level.piecesOf(level.platforms[0]!)).toEqual([[0, 96]]);
    expect(layer.root.querySelectorAll(".prop")).toHaveLength(0);
    expect(document.adoptedStyleSheets).toHaveLength(0);
    expect(new XMLSerializer().serializeToString(document.body)).toBe(before);
    holes.dispose();
  });
});
