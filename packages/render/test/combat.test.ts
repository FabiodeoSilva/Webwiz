// M3 combat prototype: the bug and spider pools stay within their caps; a hanging
// spider shows its silk; the hearts row shows full and empty hearts.
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createCombatView, createDocumentLayer, createScreenLayer } from "../src/index.js";

describe("combat view", () => {
  it("reuses one impact element and removes it on destroy", () => {
    const doc = new Window().document as unknown as Document;
    const layer = createDocumentLayer(doc, "ww-doc");
    const screen = createScreenLayer(doc, "ww-screen");
    const view = createCombatView(layer, screen, 5, 4, String);
    const frame = { bugs: [], spiders: [], hearts: 3, maxHearts: 3, safe: false };
    view.draw(frame);
    expect(view.count()).toBe(0);
    view.draw({ ...frame, impact: { x: 7, y: 10, age: 0 } });
    const burst = layer.root.querySelector(".melee-impact");
    expect(view.count()).toBe(1);
    view.draw(frame);
    expect(burst?.hasAttribute("hidden")).toBe(true);
    view.draw({ ...frame, impact: { x: 20, y: 10, age: 0 } });
    expect(layer.root.querySelector(".melee-impact")).toBe(burst);
    view.destroy();
    expect(layer.root.querySelector(".melee-impact")).toBeNull();
  });
  it("the star and the bugs stay where they are drawn: their grow and flip don't scale the move (owner, 2026-12-27)", () => {
    const doc = new Window().document as unknown as Document;
    const layer = createDocumentLayer(doc, "ww-doc");
    const screen = createScreenLayer(doc, "ww-screen");
    const view = createCombatView(layer, screen, 5, 4, String);
    const frame = { bugs: [], spiders: [], hearts: 3, maxHearts: 3, safe: false };
    for (const age of [0, 0.1, 0.19]) {
      view.draw({ ...frame, impact: { x: 3400, y: 600, age } });
      const star = layer.root.querySelector<HTMLElement>(".melee-impact")!;
      expect(star.style.scale).toBe("");
      expect(star.style.transform).toMatch(/^translate\(3400px, 600px\) scale\([\d.]+\)$/);
    }
    view.draw({ ...frame, bugs: [{ x: 3400, y: 600, w: 16, h: 10, dir: -1 as const, falling: false }] });
    const bug = layer.root.querySelector<HTMLElement>(".bug")!;
    expect(bug.style.transform).toBe("translate(3400px, 600px) scaleX(-1)");
    expect(layer.root.querySelector("style")!.textContent).not.toMatch(/scale:/);
    view.destroy();
  });
  it("at most maxBugs bug elements, reused; hearts full and empty, labelled", () => {
    const doc = new Window().document as unknown as Document;
    const layer = createDocumentLayer(doc, "ww-doc");
    const screen = createScreenLayer(doc, "ww-screen");
    const view = createCombatView(layer, screen, 5, 4, (n) => `Hearts: ${n}`);
    const bugs = Array.from({ length: 8 }, (_, i) => ({ x: i * 20, y: 10, w: 14, h: 8, dir: 1 as const, falling: false }));
    const spider = (mode: "hang" | "wall", i: number) => ({ x: i * 30, y: 50, w: 12, h: 10, mode, ax: i * 30 + 6, ay: 20, len: 30 });
    const spiders = Array.from({ length: 6 }, (_, i) => spider(i % 2 === 0 ? "hang" : "wall", i));
    view.draw({ bugs, spiders, hearts: 2, maxHearts: 3, safe: false });
    expect(view.count()).toBe(5 + 4 * 2);
    expect(layer.root.querySelectorAll(".silk:not([hidden])").length).toBe(2); // the hanging ones among the first 4
    view.draw({ bugs: bugs.slice(0, 1), spiders: [spider("wall", 0)], hearts: 2, maxHearts: 3, safe: true });
    expect(view.count()).toBe(5 + 4 * 2);
    expect(layer.root.querySelectorAll(".bug:not([hidden])").length).toBe(1);
    expect(layer.root.querySelectorAll(".spider:not([hidden])").length).toBe(1);
    expect(layer.root.querySelectorAll(".silk:not([hidden])").length).toBe(0);
    expect(screen.root.querySelectorAll(".heart").length).toBe(3);
    expect(screen.root.querySelectorAll(".heart.empty").length).toBe(1);
    expect(screen.root.querySelector(".hearts")?.getAttribute("aria-label")).toBe("Hearts: 2");
    expect(screen.root.querySelector(".hearts")?.classList.contains("safe")).toBe(true);
  });
});
