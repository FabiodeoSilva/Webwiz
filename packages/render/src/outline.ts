// The outline (extension doc, Section 5.11; ADR-024, decision 2): one clear outline
// over what a grab would take, in the document layer, so it scrolls with the page.
// One element, made once; it's written only when its box changes. Drawn as a soft warm
// glow over the target, no border or corners, fading in and out over 0.1 s (the owner's
// ruling after playtesting B2: the boxed outline was jarring); still, with reduced motion.
import type { DocumentLayer } from "./document-layer.js";

export type OutlineBox = { x: number; y: number; w: number; h: number };

/** How far the glow reaches past the target's box, px. */
const PAD = 9;
// Subtle on purpose: a faint warm glow that breathes slowly, one soft glint across it when it
// lands on a new target, and two pinpoint motes twinkling out of step. Pseudo-elements only, so
// it's still one element. With reduced motion it's the still glow.
const CSS = `
.outline {
  position: absolute; top: 0; left: 0; box-sizing: border-box; overflow: hidden;
  border-radius: 50%;
  background: radial-gradient(ellipse closest-side, rgba(255, 208, 96, .40), rgba(255, 208, 96, .22) 55%, rgba(255, 208, 96, .07) 80%, rgba(255, 208, 96, 0));
  pointer-events: none;
  opacity: 0; transition: opacity .12s ease-out;
}
.outline.on { opacity: 1; animation: ww-breathe 2.8s ease-in-out infinite; }
.outline::after {
  content: ""; position: absolute; inset: 0;
  background: linear-gradient(105deg, transparent 38%, rgba(255, 250, 228, .7) 50%, transparent 62%);
  -webkit-mask: radial-gradient(ellipse closest-side, #000 55%, transparent); mask: radial-gradient(ellipse closest-side, #000 55%, transparent);
  transform: translateX(-110%);
}
.outline.on.a::after { animation: ww-glint-a .7s ease-out .05s 1 both; }
.outline.on.b::after { animation: ww-glint-b .7s ease-out .05s 1 both; }
.outline::before {
  content: ""; position: absolute; inset: 0;
  background:
    radial-gradient(circle at 16% 30%, rgba(255, 250, 225, .95) 0 1.2px, rgba(255, 230, 150, .35) 2px, transparent 3px),
    radial-gradient(circle at 84% 68%, rgba(235, 225, 255, .95) 0 1.2px, rgba(200, 185, 255, .35) 2px, transparent 3px);
  opacity: 0;
}
.outline.on::before { animation: ww-motes 3.6s ease-in-out .4s infinite; }
@keyframes ww-breathe { 0%, 100% { opacity: .82; } 50% { opacity: 1; } }
@keyframes ww-glint-a { from { transform: translateX(-110%); } to { transform: translateX(110%); } }
@keyframes ww-glint-b { from { transform: translateX(-110%); } to { transform: translateX(110%); } }
@keyframes ww-motes { 0%, 100% { opacity: 0; } 30% { opacity: .9; } 55% { opacity: .15; } 75% { opacity: .7; } }
@media (prefers-reduced-motion: reduce) {
  .outline { transition: none; }
  .outline.on, .outline.on::before, .outline.on.a::after, .outline.on.b::after { animation: none; }
  .outline.on { opacity: 1; }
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
      // A new box: the glint sweeps once more (two names, so its animation restarts).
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
