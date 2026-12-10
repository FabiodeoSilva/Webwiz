// The reach ring (ADR-024, decision 1): a circle of ours around the wizard, in the
// document layer, that takes the mouse only inside it (the rest of the layer stays
// click-through, so the page keeps its own mouse). It's drawn faintly only while the
// pointer is in it. Moving it writes a transform only, so it can run in the frame.
import type { DocumentLayer } from "./document-layer.js";

const CSS = `
.reach {
  position: absolute; top: 0; left: 0; box-sizing: border-box;
  border-radius: 50%; clip-path: circle(50%);
  pointer-events: auto; cursor: crosshair;
  border: 1px dashed transparent;
  will-change: transform;
}
.reach.shown { border-color: rgba(245, 215, 110, .45); background: rgba(245, 215, 110, .05); }
`;

export type ReachRing = {
  /** The element that takes the mouse inside the circle (listeners go on it). */
  el: HTMLElement;
  /** Centres the ring on a document point. */
  moveTo(cx: number, cy: number): void;
  /** Drawn faintly, or not at all. */
  setShown(shown: boolean): void;
  destroy(): void;
};

export const createReachRing = (layer: DocumentLayer, radius: number): ReachRing => {
  const doc = layer.root.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = CSS;
  layer.root.appendChild(style);
  const el = doc.createElement("div");
  el.className = "reach";
  el.style.width = `${radius * 2}px`;
  el.style.height = `${radius * 2}px`;
  // First in the layer, so props drawn later sit above it.
  layer.root.insertBefore(el, layer.root.firstChild);
  let at = "";
  let shown = false;
  return {
    el,
    moveTo(cx, cy) {
      const next = `translate(${cx - radius}px, ${cy - radius}px)`;
      if (next === at) return;
      at = next;
      el.style.transform = next;
    },
    setShown(next) {
      if (next === shown) return;
      shown = next;
      el.classList.toggle("shown", next);
    },
    destroy: () => {
      el.remove();
      style.remove();
    },
  };
};
