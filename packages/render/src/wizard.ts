// The skeleton's placeholder wizard: a 54 × 44 px box, his feet (extension doc, Section 5.7),
// positioned by transform in document coordinates. Real sprites come with the art.
import type { DocumentLayer } from "./document-layer.js";

export const WIZARD_SIZE = { w: 54, h: 44 } as const;

/** B2-06: standing (or running, falling), hanging from a ledge, or climbing onto it; B4: crouched or sliding. */
export type WizardPose = "stand" | "hang" | "climb" | "crouch" | "slide";

export type PlaceholderWizard = {
  el: HTMLElement;
  moveTo(x: number, y: number): void;
  pose(p: WizardPose): void;
  /** His box now (B4: shorter crouched), px. */
  size(w: number, h: number): void;
  position(): { x: number; y: number };
  /** Out of control (ADR-032 spike): his body's angle, rad, about his box's centre; 0 upright. */
  tilt(rad: number): void;
};

export const createPlaceholderWizard = (layer: DocumentLayer): PlaceholderWizard => {
  const el = layer.root.ownerDocument.createElement("div");
  el.className = "wizard";
  layer.root.appendChild(el);
  let pos = { x: 0, y: 0 };
  let angle = 0;
  const place = () => {
    el.style.transform = angle === 0 ? `translate3d(${pos.x}px, ${pos.y}px, 0px)` : `translate3d(${pos.x}px, ${pos.y}px, 0px) rotate(${angle}rad)`;
  };
  const wizard: PlaceholderWizard = {
    el,
    moveTo(x, y) {
      pos = { x, y };
      place();
    },
    tilt(rad) {
      if (rad === angle) return;
      angle = rad;
      el.style.transformOrigin = angle === 0 ? "" : "50% 50%";
      place();
    },
    position: () => ({ ...pos }),
    pose(p) {
      el.classList.toggle("hanging", p === "hang");
      el.classList.toggle("climbing", p === "climb");
      el.classList.toggle("crouching", p === "crouch");
      el.classList.toggle("sliding", p === "slide");
    },
    size(w, h) {
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
    },
  };
  wizard.moveTo(0, 0);
  return wizard;
};
