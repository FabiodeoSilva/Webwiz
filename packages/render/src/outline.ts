// The outline (extension doc, Section 5.11; ADR-024, decision 2): one clear outline
// over what a grab would take, in the document layer, so it scrolls with the page.
// One element, made once; it's written only when its box changes.
import type { DocumentLayer } from "./document-layer.js";

export type OutlineBox = { x: number; y: number; w: number; h: number };

const CSS = `
.outline {
  position: absolute; top: 0; left: 0; box-sizing: border-box;
  border: 2px solid #f5d76e; border-radius: 3px;
  box-shadow: 0 0 0 2px rgba(75, 63, 158, .6);
  pointer-events: none;
}
.outline[hidden] { display: none; }
`;

export type Outline = {
  /** Outlines this box, or nothing. */
  show(box: OutlineBox | null): void;
  destroy(): void;
};

export const createOutline = (layer: DocumentLayer): Outline => {
  const doc = layer.root.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = CSS;
  layer.root.appendChild(style);
  const el = doc.createElement("div");
  el.className = "outline";
  el.hidden = true;
  layer.root.appendChild(el);
  let written = "hidden";
  return {
    show(b) {
      const next = b ? `${b.x},${b.y},${b.w},${b.h}` : "hidden";
      if (next === written) return;
      written = next;
      if (!b) {
        el.hidden = true;
        return;
      }
      el.hidden = false;
      el.style.transform = `translate(${b.x - 2}px, ${b.y - 2}px)`;
      el.style.width = `${b.w + 4}px`;
      el.style.height = `${b.h + 4}px`;
    },
    destroy: () => {
      el.remove();
      style.remove();
    },
  };
};
