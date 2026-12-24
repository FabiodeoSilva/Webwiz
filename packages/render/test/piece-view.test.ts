// B4's one-element-per-body variant: a body's letters merge into the fewest runs, and a
// body draws as one element moved by one transform.
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createDocumentLayer, createPieceView, pieceRuns, type PieceAtom, type PropTextStyle } from "../src/index.js";

const serif: PropTextStyle = { family: "serif", sizePx: 14, weight: 400, italic: false, color: "#202122" };
const letter = (text: string, x: number, o: Partial<PieceAtom> = {}): PieceAtom => ({ text, style: serif, x, y: 0, w: 8, h: 16, join: "w1", ...o });

describe("B4: one element per body", () => {
  it("merges letters of one word, side by side, into one run, in reading order", () => {
    const runs = pieceRuns([letter("r", 12), letter("o", -4), letter("d", 4)]);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ text: "odr", members: [1, 2, 0], x: 4, w: 24 });
  });

  it("keeps apart what doesn't belong together", () => {
    // Another word, another style, another line, a gap, no join, right-to-left text.
    expect(pieceRuns([letter("a", 0), letter("b", 8, { join: "w2" })])).toHaveLength(2);
    expect(pieceRuns([letter("a", 0), letter("b", 8, { style: { ...serif, weight: 700 } })])).toHaveLength(2);
    expect(pieceRuns([letter("a", 0), letter("b", 8, { y: 18 })])).toHaveLength(2);
    expect(pieceRuns([letter("a", 0), letter("b", 11)])).toHaveLength(2);
    expect(pieceRuns([letter("a", 0, { join: undefined }), letter("b", 8, { join: undefined })])).toHaveLength(2);
    const rtl = { ...serif, dir: "rtl" as const };
    expect(pieceRuns([letter("א", 0, { style: rtl }), letter("ב", 8, { style: rtl })])).toHaveLength(2);
    // Within the slack it still touches.
    expect(pieceRuns([letter("a", 0), letter("b", 8.9)])).toHaveLength(1);
  });

  it("draws one run as one element, and turns it about the body's centre", () => {
    const doc = new Window().document as unknown as Document;
    const layer = createDocumentLayer(doc, "ww-test");
    const before = layer.root.querySelectorAll("div").length;
    const view = createPieceView(layer, pieceRuns([letter("a", 10), letter("b", 18)]), "body");
    expect(layer.root.querySelectorAll("div").length - before).toBe(1);
    expect(view.el.textContent).toBe("ab");
    view.moveTo(100, 50, Math.PI / 2);
    // The run's centre (14, 0) turned a quarter: (100, 64); its 16 × 16 box's corner there.
    expect(view.el.style.transform).toBe("translate3d(92px, 56px, 0px) rotate(1.5707963267948966rad)");
    view.destroy();
    expect(layer.root.querySelectorAll("div").length).toBe(before);
  });

  it("draws several runs inside one element of the body's, moved by one transform", () => {
    const doc = new Window().document as unknown as Document;
    const layer = createDocumentLayer(doc, "ww-test");
    const view = createPieceView(layer, pieceRuns([letter("a", 0), letter("b", 40, { join: "w2" })]), "body");
    expect(view.el.children).toHaveLength(2);
    expect(view.el.textContent).toBe("ab");
    view.moveTo(10, 20, 0);
    expect(view.el.style.transform).toBe("translate3d(10px, 20px, 0px) rotate(0rad)");
    expect((view.el.children[1] as HTMLElement).style.transform).toBe("translate(36px, -8px)");
  });
});
