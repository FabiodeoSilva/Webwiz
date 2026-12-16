// The contextual ledge hint (ADR-027, section 4): while the wizard is in the air, a
// small glint at the corner of each ledge he could catch within about half a second,
// at most four, fading as the catch gets further away in time. Nothing is drawn
// while he stands, hangs or slides, and nothing stays: each frame says what shows.
// With reduced motion the glint is a still mark at full strength. A pool of at most
// `max` elements in the document layer (they scroll with the page), made as needed.
import type { DocumentLayer } from "./document-layer.js";

/** A ledge to mark: its corner, which side he'd hang on, and how strong the mark is (0-1). */
export type Glint = { x: number; y: number; side: -1 | 1; strength: number };

const SIZE = 8;

const CSS = `
.glint {
  position: absolute; top: 0; left: 0; width: ${SIZE}px; height: ${SIZE}px; pointer-events: none;
  background: radial-gradient(circle, rgba(255, 246, 196, 1) 0, rgba(255, 214, 92, .9) 35%, rgba(255, 214, 92, 0) 70%);
  border-radius: 50%;
}
.glint[hidden] { display: none; }
.glint.twinkle { animation: ww-glint 0.6s ease-in-out infinite alternate; }
@keyframes ww-glint { from { scale: 0.8; } to { scale: 1.15; } }
`;

export type Glints = {
  /** What to mark this frame; an empty list hides every glint. */
  show(glints: readonly Glint[]): void;
  /** Glint elements in the layer now (showing or hidden). */
  count(): number;
  /** Glints showing now. */
  showing(): number;
  destroy(): void;
};

export const createGlints = (layer: DocumentLayer, max: number, reducedMotion: boolean): Glints => {
  const doc = layer.root.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = CSS;
  layer.root.appendChild(style);
  const pool: HTMLElement[] = [];
  let shown = 0;
  return {
    show(glints) {
      const list = glints.slice(0, max);
      while (pool.length < list.length) {
        const el = doc.createElement("div");
        el.className = reducedMotion ? "glint" : "glint twinkle";
        el.hidden = true;
        layer.root.appendChild(el);
        pool.push(el);
      }
      pool.forEach((el, i) => {
        const g = list[i];
        if (!g) {
          el.hidden = true;
          return;
        }
        // Centered on the corner, nudged onto the surface's side.
        el.style.transform = `translate(${g.x - SIZE / 2 + (g.side * SIZE) / 4}px, ${g.y - SIZE / 2}px)`;
        el.style.opacity = String(reducedMotion ? 1 : Math.max(0.15, Math.min(1, g.strength)));
        el.hidden = false;
      });
      shown = list.length;
    },
    count: () => pool.length,
    showing: () => shown,
    destroy() {
      for (const el of pool) el.remove();
      pool.length = 0;
      style.remove();
      shown = 0;
    },
  };
};
