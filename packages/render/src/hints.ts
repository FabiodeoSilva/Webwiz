// Affordance hints (extension doc, Section 5.11; ADR-021, decisions 3 and 10): a subtle
// outline over each element in reach, in the document layer, so it scrolls with the
// page; the selected one stronger. At most `max` outlines exist, made as needed and
// reused (they count toward the layer's 100-element budget).
import type { DocumentLayer } from "./document-layer.js";

export type HintBox = { x: number; y: number; w: number; h: number };

const CSS = `
.hint {
  position: absolute; top: 0; left: 0; box-sizing: border-box;
  border: 1px dashed rgba(245, 215, 110, .75); border-radius: 3px;
  pointer-events: none;
}
.hint.selected { border: 2px solid #f5d76e; box-shadow: 0 0 0 2px rgba(75, 63, 158, .6); }
.hint[hidden] { display: none; }
`;

export type Hints = {
  /** Outlines these boxes (nearest first); `selected` is an index into them, or -1. */
  show(boxes: readonly HintBox[], selected: number): void;
  /** Outlines in the layer now (shown or hidden). */
  count(): number;
  destroy(): void;
};

export const createHints = (layer: DocumentLayer, max: number): Hints => {
  const doc = layer.root.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = CSS;
  layer.root.appendChild(style);
  const pool: HTMLElement[] = [];
  // What each outline shows now, as written: unchanged hints aren't written again.
  const written: string[] = [];
  return {
    show(boxes, selected) {
      const n = Math.min(boxes.length, max);
      while (pool.length < n) {
        const el = doc.createElement("div");
        el.className = "hint";
        el.hidden = true;
        layer.root.appendChild(el);
        pool.push(el);
        written.push("");
      }
      pool.forEach((el, i) => {
        const b = boxes[i];
        const next = i < n && b ? `${b.x},${b.y},${b.w},${b.h},${i === selected}` : "hidden";
        if (written[i] === next) return;
        written[i] = next;
        if (next === "hidden" || !b) {
          el.hidden = true;
          return;
        }
        el.hidden = false;
        el.classList.toggle("selected", i === selected);
        el.style.transform = `translate(${b.x - 2}px, ${b.y - 2}px)`;
        el.style.width = `${b.w + 4}px`;
        el.style.height = `${b.h + 4}px`;
      });
    },
    count: () => pool.length,
    destroy: () => {
      for (const el of pool) el.remove();
      style.remove();
    },
  };
};
