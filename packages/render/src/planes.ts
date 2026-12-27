// Seeing the planes (ADR-031, decision 5), in our document layer only (rule 1). Jay is drawn
// Far limbs, torso, Near limbs; Fore draws over everything but the Screen, larger, with a
// soft wide shadow; Back is behind the page: drawn only through the page's open holes,
// dimmed and smaller. The values are tuning in content (PlaneLook).
import type { DocumentLayer, PageBox } from "./index.js";
import { holePath, validHoleRect } from "./hole-catcher-pool.js";

export type DrawPlane = "fore" | "near" | "play" | "far" | "back";
/** The depth cues (content's PLANE_LOOK). */
export type PlaneLook = { foreScale: number; foreShadowPx: number; foreShadowAlpha: number; farDim: number; backScale: number; backDim: number };

export type PlaneStage = {
  /** The container behind the page's holes; Back views live in it. */
  readonly back: HTMLElement;
  /** Puts a view in its plane: its cue, and for Back, behind the holes. */
  place(el: HTMLElement, plane: DrawPlane): void;
  /** The page's open holes, document px: Back is seen only through them. */
  setHoles(rects: readonly PageBox[]): void;
  /** Playtest builds (the lab): show Back whole, not only through holes, to see what fell behind the page. */
  seeBehind(on: boolean): void;
  /** Playtest builds (the lab's planes stack): hides or shows one plane's drawings; the game is unchanged. */
  showPlane(plane: DrawPlane, on: boolean): void;
  destroy(): void;
};

const cssOf = (look: PlaneLook) => `
.prop[data-plane="near"] { z-index: 2; }
.prop[data-plane="fore"] { z-index: 3; scale: ${look.foreScale}; filter: drop-shadow(0 ${look.foreShadowPx / 2}px ${look.foreShadowPx}px rgba(0, 0, 0, ${look.foreShadowAlpha})); }
.prop[data-plane="far"] { z-index: 0; filter: brightness(${look.farDim}); }
.ww-back { position: absolute; top: 0; left: 0; right: 0; bottom: 0; z-index: 0; pointer-events: none; }
.ww-back .prop { scale: ${look.backScale}; filter: brightness(${look.backDim}); }
`;

/** Clips to nothing: with no hole open, Back can't be seen. */
export const NO_HOLES_CLIP = "polygon(0px 0px, 0px 0px, 0px 0px)";

export const createPlaneStage = (layer: DocumentLayer, look: PlaneLook): PlaneStage => {
  const doc = layer.root.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = cssOf(look);
  layer.root.appendChild(style);
  const back = doc.createElement("div");
  back.className = "ww-back";
  back.style.clipPath = NO_HOLES_CLIP;
  // First, so every other view draws over it: it is behind the page.
  layer.root.insertBefore(back, layer.root.firstChild);
  let clip = NO_HOLES_CLIP;
  let behind = false;
  const hidden = new Set<DrawPlane>();
  const hideStyle = doc.createElement("style");
  layer.root.appendChild(hideStyle);
  return {
    back,
    place(el, plane) {
      if (el.dataset["plane"] !== plane) el.dataset["plane"] = plane;
      if (plane === "back") {
        if (el.parentNode !== back) back.appendChild(el);
      } else if (el.parentNode === back) layer.root.appendChild(el);
    },
    setHoles(rects) {
      const d = holePath(rects.filter(validHoleRect));
      const next = d ? `path("${d}")` : NO_HOLES_CLIP;
      if (next === clip) return;
      clip = next;
      if (!behind) back.style.clipPath = next;
    },
    showPlane(plane, on) {
      if (on) hidden.delete(plane); else hidden.add(plane);
      hideStyle.textContent = [...hidden].map((p) => (p === "back" ? ".ww-back { visibility: hidden; }" : `.prop[data-plane="${p}"] { visibility: hidden; }`)).join("\n");
    },
    seeBehind(on) {
      behind = on;
      back.style.clipPath = on ? "none" : clip;
    },
    destroy() {
      back.remove();
      style.remove();
      hideStyle.remove();
    },
  };
};
