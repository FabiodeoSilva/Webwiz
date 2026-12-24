// B4's bake-on-settle variant: an island's letters painted once into the tiles they touch.
import { describe, expect, it } from "vitest";
import { BAKE_TILE_PX, bakeIsland, type DebrisAtom, type DocumentLayer } from "../src/index.js";

const atom = (o: Partial<DebrisAtom> = {}): DebrisAtom => ({
  id: "a", x: 10, y: 10, w: 8, h: 16, angle: 0, text: "a",
  style: { family: "serif", sizePx: 14, weight: 400, italic: false, color: "#202122" }, ...o,
});

/** Instrumented canvases, not a browser: what's painted, where, and what's published. */
const rig = (contexts = true) => {
  const canvases: { painted: string[]; transform: number[]; removed: boolean; width: number; height: number; style: Record<string, string> }[] = [];
  const inserted: unknown[] = [];
  const doc = {
    createElement: () => {
      const c = { painted: [] as string[], transform: [] as number[], removed: false, width: 300, height: 150, style: {} as Record<string, string>, className: "",
        setAttribute() {}, remove() { c.removed = true; },
        getContext: () => contexts ? {
          font: "", fillStyle: "", direction: "", textAlign: "", textBaseline: "",
          setTransform: (...t: number[]) => { c.transform = t; }, save() {}, restore() {}, translate() {}, rotate() {}, beginPath() {}, rect() {}, clip() {},
          fillText: (t: string) => { c.painted.push(t); },
        } : null };
      canvases.push(c);
      return c;
    },
  };
  const layer = { root: { ownerDocument: doc, insertBefore: (el: unknown) => { inserted.push(el); } } } as unknown as DocumentLayer;
  return { layer, canvases, inserted };
};

describe("B4: bake on settle", () => {
  it("paints each letter into the tiles it touches, and makes no tile without ink", () => {
    const r = rig();
    // Two letters a tile and more apart: three tiles span the box, the middle one is empty.
    const far = BAKE_TILE_PX * 2 + 10;
    const baked = bakeIsland(r.layer, null, { x: 6, y: 2, w: far + 8 - 6, h: 16 }, [atom(), atom({ id: "b", text: "b", x: far })], 2);
    expect(baked).toMatchObject({ tiles: 2, atoms: 2 });
    expect(r.inserted).toHaveLength(2);
    expect(r.canvases.map((c) => c.painted)).toEqual([["a"], ["b"]]);
    // Backing at the device ratio; the tile drawn in document px from its corner.
    expect(r.canvases[0]).toMatchObject({ width: BAKE_TILE_PX * 2, transform: [2, 0, 0, 2, -8, 0] });
    expect(r.canvases[0]!.style["transform"]).toBe("translate3d(4px, 0px, 0px)");
    baked.destroy();
    expect(r.canvases.every((c) => c.removed && c.width === 1)).toBe(true);
  });

  it("publishes nothing when it can't paint", () => {
    const r = rig(false);
    expect(() => bakeIsland(r.layer, null, { x: 0, y: 0, w: 20, h: 20 }, [atom()], 1)).toThrow(/Canvas2D/);
    expect(r.inserted).toHaveLength(0);
    expect(() => bakeIsland(rig().layer, null, { x: 0, y: 0, w: 20, h: 20 }, [atom(), atom()], 1)).toThrow(/duplicate/);
  });
});
