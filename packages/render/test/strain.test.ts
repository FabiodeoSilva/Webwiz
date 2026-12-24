// P2 B3: strain shows in over STRAIN_IN_MS, and is gone within 300 ms of letting go (the
// plan's exit criterion); its crack stays inside the body and keeps its shape.
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { STRAIN_IN_MS, STRAIN_OUT_MS, crackPath, createDocumentLayer, createStrain, strainLevel, type StrainMark } from "../src/index.js";

const mark: StrainMark = { id: "prop:7", box: { x: 100, y: 200, w: 300, h: 60 }, at: { x: 180, y: 230 } };

describe("B3: strain", () => {
  it("comes in quickly and is fully gone within 300 ms of letting go", () => {
    expect(strainLevel(0, 0, null)).toBe(0);
    expect(strainLevel(STRAIN_IN_MS, 0, null)).toBe(1);
    expect(strainLevel(5000, 0, null)).toBe(1);
    expect(strainLevel(1000, 0, 1000)).toBe(1);
    expect(strainLevel(1000 + STRAIN_OUT_MS / 2, 0, 1000)).toBeCloseTo(0.5, 5);
    expect(STRAIN_OUT_MS).toBeLessThanOrEqual(300);
    expect(strainLevel(1300, 0, 1000)).toBe(0);
    // Let go before it was fully in: it never rises past where it was.
    expect(strainLevel(60, 0, 40)).toBeLessThanOrEqual(strainLevel(40, 0, null));
  });

  it("cracks from the top edge at the weakest point, inside the body, the same shape every time", () => {
    const a = crackPath(mark, 0.8), b = crackPath(mark, 0.8);
    expect(a).toEqual(b);
    expect(a.main[0]).toEqual({ x: 180, y: 200 });
    for (const p of [...a.main, ...a.branch]) {
      expect(p.x).toBeGreaterThanOrEqual(100);
      expect(p.x).toBeLessThanOrEqual(400);
      expect(p.y).toBeGreaterThanOrEqual(200);
      expect(p.y).toBeLessThanOrEqual(260);
    }
    expect(a.main.at(-1)!.y).toBeCloseTo(200 + 60 * 0.8, 5);
    for (const p of a.main) expect(Math.abs(p.x - 180)).toBeLessThanOrEqual(6);
    // A point outside the body is pulled inside it.
    expect(crackPath({ ...mark, at: { x: 50, y: 0 } }, 0.5).main[0]!.x).toBe(101);
  });

  it("draws in our layer only, one canvas, and leaves nothing behind", () => {
    const win = new Window({ url: "https://en.wikipedia.org/wiki/X" });
    const doc = win.document as unknown as Document;
    const before = [doc.body.childNodes.length, doc.documentElement.childNodes.length];
    const layer = createDocumentLayer(doc, "ww-1");
    const strain = createStrain(layer.root, { win: win as unknown as globalThis.Window });
    strain.set([mark]);
    strain.set([]);
    expect(layer.root.querySelectorAll("canvas.strain")).toHaveLength(1);
    strain.destroy();
    expect(layer.root.querySelectorAll("canvas.strain")).toHaveLength(0);
    layer.destroy();
    expect([doc.body.childNodes.length, doc.documentElement.childNodes.length]).toEqual(before);
  });
});
