// @vitest-environment happy-dom
// ADR-031, decision 5 and PL6: Back is drawn only through the page's open holes; Fore and Near over the rest.
import { describe, expect, it } from "vitest";
import { createDocumentLayer } from "../src/document-layer.js";
import { createPlaneStage, NO_HOLES_CLIP, type PlaneLook } from "../src/planes.js";

const LOOK: PlaneLook = { foreScale: 1.08, foreShadowPx: 16, foreShadowAlpha: 0.25, farDim: 0.85, backScale: 0.94, backDim: 0.7 };
const setup = () => {
  const layer = createDocumentLayer(document, "planes-test");
  const other = document.createElement("div");
  layer.root.appendChild(other);
  const stage = createPlaneStage(layer, LOOK);
  const view = document.createElement("div");
  view.className = "prop";
  layer.root.appendChild(view);
  return { layer, stage, view, other };
};

describe("ADR-031: drawing the planes", () => {
  it("the lab's view behind the page: Back seen whole while on, and the holes' clip again when off", () => {
    const { stage } = setup();
    stage.setHoles([{ x: 500, y: 996, w: 60, h: 18 }]);
    const holes = stage.back.style.clipPath;
    stage.seeBehind(true);
    expect(stage.back.style.clipPath).toBe("none");
    stage.setHoles([]); // holes heal while it's on: still whole
    expect(stage.back.style.clipPath).toBe("none");
    stage.seeBehind(false);
    expect(stage.back.style.clipPath).toBe(NO_HOLES_CLIP);
    stage.setHoles([{ x: 500, y: 996, w: 60, h: 18 }]);
    expect(stage.back.style.clipPath).toBe(holes);
  });

  it("PL6: a view in Back moves behind everything, and is seen only through the open holes", () => {
    const { layer, stage, view } = setup();
    expect(stage.back.style.clipPath, "no hole: nothing of Back shows").toBe(NO_HOLES_CLIP);
    stage.place(view, "back");
    expect(view.parentNode).toBe(stage.back);
    expect(layer.root.firstElementChild, "drawn first: behind every other view").toBe(stage.back);
    stage.setHoles([{ x: 500, y: 996, w: 60, h: 18 }, { x: 100, y: 40, w: 30, h: 10 }]);
    expect(stage.back.style.clipPath).toBe('path("M 500 996 H 560 V 1014 H 500 Z M 100 40 H 130 V 50 H 100 Z")');
    stage.setHoles([]);
    expect(stage.back.style.clipPath, "the holes healed").toBe(NO_HOLES_CLIP);
    // Back to Play: out from behind the page.
    stage.place(view, "play");
    expect(view.parentNode).toBe(layer.root);
    expect(view.dataset["plane"]).toBe("play");
  });

  it("marks each plane on its view, with the tuned cues in the layer's style", () => {
    const { layer, stage, view } = setup();
    for (const plane of ["fore", "near", "far", "play"] as const) {
      stage.place(view, plane);
      expect(view.dataset["plane"]).toBe(plane);
      expect(view.parentNode).toBe(layer.root);
    }
    const css = [...layer.root.querySelectorAll("style")].map((s) => s.textContent).join("");
    expect(css).toContain('.prop[data-plane="fore"] { z-index: 3; scale: 1.08;');
    expect(css).toContain(".ww-back .prop { scale: 0.94; filter: brightness(0.7); }");
    stage.destroy();
    expect(layer.root.querySelector(".ww-back")).toBeNull();
  });
});
