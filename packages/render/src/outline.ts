// The outline (extension doc, Section 5.11; ADR-024, decision 2): one clear cue over what
// a grab would take, in the document layer, so it scrolls with the page. One element (a
// canvas, `cue.ts`), made once. Its look is one of the owner's six (the boxed outline was
// jarring after playtesting B2); the iridescent liquid by default (owner, 2026-12-30), and playtest builds can switch it.
import { createCue, type CueObstacle, type CueStyle } from "./cue.js";
import type { DocumentLayer } from "./document-layer.js";

export type OutlineBox = { x: number; y: number; w: number; h: number };

export type Outline = {
  /** Outlines this box, or nothing. */
  show(box: OutlineBox | null): void;
  /** Picks the cue's look (playtest builds). */
  setStyle(style: CueStyle): void;
  /** The game's time rate and one step (playtest builds: the lab). */
  setRate(rate: number): void;
  step(ms: number): void;
  readonly style: CueStyle;
  destroy(): void;
};

/** `obstacles`: the lines of text in view, which the beam of light may bounce off (read only when it travels). */
export const createOutline = (layer: DocumentLayer, style?: CueStyle, obstacles?: () => readonly CueObstacle[]): Outline => {
  const cue = createCue(layer.root, { ...(style ? { style } : {}), ...(obstacles ? { obstacles } : {}) });
  return {
    show: (b) => cue.show(b),
    setStyle: (s) => cue.setStyle(s),
    setRate: (r) => cue.setRate(r),
    step: (ms) => cue.step(ms),
    get style() { return cue.style; },
    destroy: () => cue.destroy(),
  };
};
