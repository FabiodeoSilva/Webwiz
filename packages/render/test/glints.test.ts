// ADR-027, section 4: the glints are a pool of at most four, hidden when nothing's ahead.
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createDocumentLayer, createGlints } from "../src/index.js";

const layer = () => {
  const win = new Window();
  return createDocumentLayer(win.document as unknown as Document, "ww-test");
};

describe("glints", () => {
  it("shows at most four, reuses its elements, and hides them all on an empty list", () => {
    const g = createGlints(layer(), 4, false);
    const at = (n: number) => Array.from({ length: n }, (_, i) => ({ x: 100 + i * 10, y: 200, side: 1 as const, strength: 1 - i / 5 }));
    g.show(at(6));
    expect([g.count(), g.showing()]).toEqual([4, 4]);
    g.show(at(2));
    expect([g.count(), g.showing()]).toEqual([4, 2]);
    g.show([]);
    expect(g.showing()).toBe(0);
    g.destroy();
    expect(g.count()).toBe(0);
  });

  it("with reduced motion, a still mark at full strength", () => {
    const l = layer();
    const g = createGlints(l, 4, true);
    g.show([{ x: 10, y: 10, side: -1, strength: 0.2 }]);
    const el = l.root.querySelector(".glint") as HTMLElement;
    expect(el.classList.contains("twinkle")).toBe(false);
    expect(el.style.opacity).toBe("1");
  });
});
