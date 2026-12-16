import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createLevelInspector } from "../src/index.js";

const level = {
  platforms: [
    { x0: 10, x1: 300, y: 100, blockId: 0, charStart: 0, charEnd: 40, kind: "line" as const },
    { x0: 10, x1: 250, y: 124, blockId: 0, charStart: 40, charEnd: 70, kind: "line" as const },
    { x0: 400, x1: 900, y: 500, blockId: 1, charStart: 0, charEnd: 99, kind: "block-top" as const },
  ],
  solids: [{ x: 600, y: 80, w: 300, h: 200, blockId: -1 }],
  width: 1280,
  height: 4000,
  contentEmPx: 14,
};

const setup = () => {
  const doc = new Window().document as unknown as Document;
  const host = doc.createElement("div");
  const root = host.attachShadow({ mode: "open" });
  doc.body.appendChild(host);
  return { doc, root };
};

describe("level inspector (S1 playtest build)", () => {
  it("draws nothing until shown, then the whole level in one svg", () => {
    const { root } = setup();
    const inspector = createLevelInspector(root, () => level);
    expect(root.querySelector("svg")).toBeNull();
    inspector.toggle();
    const svg = root.querySelector("svg") as SVGSVGElement;
    expect(svg.getAttribute("width")).toBe("1280");
    expect(svg.getAttribute("height")).toBe("4000");
    expect(root.querySelectorAll("svg *").length).toBeLessThanOrEqual(10); // one path per kind (ADR-027: ledges and six reasons): within the layer's element budget
    expect(root.querySelector(".lines")?.getAttribute("d")).toBe("M10 100H300M10 124H250");
    expect(root.querySelector(".tops")?.getAttribute("d")).toBe("M400 500H900");
    expect(root.querySelector(".solids")?.getAttribute("d")).toBe("M600 80h300v200h-300z");
  });

  it("redraws from the level in play, and hides again", () => {
    const { root } = setup();
    let current = level;
    const inspector = createLevelInspector(root, () => current);
    inspector.toggle();
    current = { ...level, platforms: level.platforms.slice(0, 1) };
    inspector.refresh();
    expect(root.querySelector(".lines")?.getAttribute("d")).toBe("M10 100H300");
    inspector.toggle();
    expect(root.querySelector("svg")).toBeNull();
    expect(inspector.visible).toBe(false);
  });
});
