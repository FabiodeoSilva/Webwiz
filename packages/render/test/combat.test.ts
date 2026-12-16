// M3 combat prototype: the bug pool stays within its cap; the hearts row shows full and empty hearts.
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createCombatView, createDocumentLayer, createScreenLayer } from "../src/index.js";

describe("combat view", () => {
  it("at most maxBugs bug elements, reused; hearts full and empty, labelled", () => {
    const doc = new Window().document as unknown as Document;
    const layer = createDocumentLayer(doc, "ww-doc");
    const screen = createScreenLayer(doc, "ww-screen");
    const view = createCombatView(layer, screen, 5, (n) => `Hearts: ${n}`);
    const bugs = Array.from({ length: 8 }, (_, i) => ({ x: i * 20, y: 10, w: 14, h: 8, dir: 1 as const, falling: false }));
    view.draw(bugs, 2, 3, false);
    expect(view.count()).toBe(5);
    view.draw(bugs.slice(0, 1), 2, 3, true);
    expect(view.count()).toBe(5);
    expect(layer.root.querySelectorAll(".bug:not([hidden])").length).toBe(1);
    expect(screen.root.querySelectorAll(".heart").length).toBe(3);
    expect(screen.root.querySelectorAll(".heart.empty").length).toBe(1);
    expect(screen.root.querySelector(".hearts")?.getAttribute("aria-label")).toBe("Hearts: 2");
    expect(screen.root.querySelector(".hearts")?.classList.contains("safe")).toBe(true);
  });
});
