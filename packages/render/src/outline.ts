// The outline (extension doc, Section 5.11; ADR-024, decision 2): one clear outline
// over what a grab would take, in the document layer, so it scrolls with the page.
// One element, made once; it's written only when its box changes. Drawn as a soft warm
// glow over the target, no border or corners, fading in and out over 0.1 s (the owner's
// ruling after playtesting B2: the boxed outline was jarring); still, with reduced motion.
import type { DocumentLayer } from "./document-layer.js";

export type OutlineBox = { x: number; y: number; w: number; h: number };

/** How far the glow reaches past the target's box, px. */
const PAD = 9;
// A soap bubble over the target, subtle on purpose: clear in the middle, a thin film of
// pastel colours at its rim whose hues drift slowly round, a small bright highlight up and to the
// left, and on a new target it swells gently into place. Pseudo-elements only, so it's still
// one element. With reduced motion it is the still bubble.
const FILM = "rgba(255, 170, 205, .42), rgba(190, 170, 255, .42), rgba(140, 215, 255, .42), rgba(150, 240, 200, .38), rgba(255, 225, 140, .42), rgba(255, 170, 205, .42)";
const RIM = "radial-gradient(ellipse closest-side, transparent 52%, #000 74%, #000 84%, transparent 100%)";
const CSS = `
.outline {
  position: absolute; top: 0; left: 0; box-sizing: border-box; overflow: hidden;
  border-radius: 50%;
  background: radial-gradient(ellipse closest-side, rgba(255, 255, 255, .10), rgba(220, 235, 255, .10) 70%, rgba(255, 255, 255, 0));
  pointer-events: none;
  opacity: 0; transform-origin: center; transition: opacity .14s ease-out;
}
.outline.on { opacity: 1; }
.outline::after {
  content: ""; position: absolute; inset: 0;
  background: conic-gradient(from 210deg, ${FILM});
  -webkit-mask: ${RIM}; mask: ${RIM};
}
.outline.on::after { animation: ww-film 9s linear infinite; }
.outline::before {
  content: ""; position: absolute; inset: 0;
  background:
    radial-gradient(ellipse 22% 16% at 26% 28%, rgba(255, 255, 255, .85), rgba(255, 255, 255, 0) 100%),
    radial-gradient(ellipse 7% 6% at 76% 74%, rgba(255, 255, 255, .55), rgba(255, 255, 255, 0) 100%);
}
.outline.on.a { animation: ww-swell-a .45s cubic-bezier(.3, 1.4, .5, 1) both; }
.outline.on.b { animation: ww-swell-b .45s cubic-bezier(.3, 1.4, .5, 1) both; }
@keyframes ww-film { to { filter: hue-rotate(1turn); } }
@keyframes ww-swell-a { from { scale: .9; } to { scale: 1; } }
@keyframes ww-swell-b { from { scale: .9; } to { scale: 1; } }
@media (prefers-reduced-motion: reduce) {
  .outline { transition: none; }
  .outline.on.a, .outline.on.b, .outline.on::after { animation: none; }
}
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
  layer.root.appendChild(el);
  let written = "hidden";
  return {
    show(b) {
      const next = b ? `${b.x},${b.y},${b.w},${b.h}` : "hidden";
      if (next === written) return;
      written = next;
      if (!b) {
        el.classList.remove("on"); // fades out where it was
        return;
      }
      // A new box: it swells into place again (two names, so its animation restarts).
      const glint = el.classList.contains("a") ? "b" : "a";
      el.classList.remove("a", "b");
      el.classList.add("on", glint);
      el.style.transform = `translate(${b.x - PAD}px, ${b.y - PAD}px)`;
      el.style.width = `${b.w + 2 * PAD}px`;
      el.style.height = `${b.h + 2 * PAD}px`;
    },
    destroy: () => {
      el.remove();
      style.remove();
    },
  };
};
