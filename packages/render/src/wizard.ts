// The skeleton's placeholder wizard: an 18 × 44 px box (extension doc, Section 5.7),
// positioned by transform in document coordinates. Real sprites come with the art.
import type { DocumentLayer } from "./document-layer.js";

export const WIZARD_SIZE = { w: 18, h: 44 } as const;

export type PlaceholderWizard = {
  el: HTMLElement;
  moveTo(x: number, y: number): void;
  position(): { x: number; y: number };
};

export const createPlaceholderWizard = (layer: DocumentLayer): PlaceholderWizard => {
  const el = layer.root.ownerDocument.createElement("div");
  el.className = "wizard";
  layer.root.appendChild(el);
  let pos = { x: 0, y: 0 };
  const wizard: PlaceholderWizard = {
    el,
    moveTo(x, y) {
      pos = { x, y };
      el.style.transform = `translate3d(${x}px, ${y}px, 0px)`;
    },
    position: () => ({ ...pos }),
  };
  wizard.moveTo(0, 0);
  return wizard;
};
