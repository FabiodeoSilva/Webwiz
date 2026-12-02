// The camera (extension doc, Section 5.10). It nudges instead of controlling:
// the page scrolls natively, and the camera only calls for a scroll when the
// wizard leaves the middle 60% of the screen. If the player scrolls away on
// purpose, it detaches and an arrow at the screen edge points to the wizard,
// until the wizard is back in the comfort box or the player presses recenter.
// Pure: the game passes in what it measured and applies the plan.

export type Box = { x: number; y: number; w: number; h: number };
export type Viewport = { scrollX: number; scrollY: number; width: number; height: number };

export type CameraState = { mode: "attached" | "detached"; nudgeUntil: number };
export const initialCamera: CameraState = { mode: "attached", nudgeUntil: 0 };

export type CameraInput = {
  /** The wizard, in document coordinates. */
  wizard: Box;
  view: Viewport;
  doc: { width: number; height: number };
  /** Milliseconds, from the caller's clock. */
  now: number;
  /** The page scrolled since the last frame, and not by us. */
  userScrolled: boolean;
  reducedMotion: boolean;
  recenter: boolean;
};

export type CameraPlan = {
  state: CameraState;
  scrollTo?: { left: number; top: number; behavior: "smooth" | "instant" };
  /** Where to draw the arrow pointing to an off-screen wizard, in screen coordinates. */
  arrow: { x: number; y: number; angle: number } | null;
};

/** The comfort box leaves this share of the screen on each side. */
const MARGIN = 0.2;
/** How long a smooth nudge is left to finish before another may start. */
export const NUDGE_MS = 700;
/** The arrow's distance from the screen edge. */
const ARROW_INSET = 24;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const planCamera = (state: CameraState, i: CameraInput): CameraPlan => {
  const cx = i.wizard.x + i.wizard.w / 2;
  const cy = i.wizard.y + i.wizard.h / 2;
  const v = i.view;
  const inBoxX = cx >= v.scrollX + v.width * MARGIN && cx <= v.scrollX + v.width * (1 - MARGIN);
  const inBoxY = cy >= v.scrollY + v.height * MARGIN && cy <= v.scrollY + v.height * (1 - MARGIN);
  const onScreen = cx >= v.scrollX && cx <= v.scrollX + v.width && cy >= v.scrollY && cy <= v.scrollY + v.height;
  const behavior: "smooth" | "instant" = i.reducedMotion ? "instant" : "smooth";
  const centre = (x: boolean, y: boolean) => ({
    left: x ? clamp(Math.round(cx - v.width / 2), 0, Math.max(0, i.doc.width - v.width)) : v.scrollX,
    top: y ? clamp(Math.round(cy - v.height / 2), 0, Math.max(0, i.doc.height - v.height)) : v.scrollY,
    behavior,
  });
  const nudged = (scrollTo: ReturnType<typeof centre>): CameraPlan => ({
    state: { mode: "attached", nudgeUntil: i.now + (i.reducedMotion ? 0 : NUDGE_MS) },
    scrollTo,
    arrow: null,
  });

  if (i.recenter) return nudged(centre(true, true));

  let mode = state.mode;
  if (inBoxX && inBoxY) mode = "attached";
  else if (i.userScrolled) mode = "detached";

  if (mode === "detached") {
    if (onScreen) return { state: { ...state, mode }, arrow: null };
    // From the screen's centre toward the wizard, stopped at the edge.
    const dx = cx - (v.scrollX + v.width / 2);
    const dy = cy - (v.scrollY + v.height / 2);
    const angle = Math.atan2(dy, dx);
    const halfW = v.width / 2 - ARROW_INSET;
    const halfH = v.height / 2 - ARROW_INSET;
    const scale = Math.min(halfW / Math.max(Math.abs(dx), 1e-9), halfH / Math.max(Math.abs(dy), 1e-9));
    return {
      state: { ...state, mode },
      arrow: { x: Math.round(v.width / 2 + dx * scale), y: Math.round(v.height / 2 + dy * scale), angle },
    };
  }
  if ((inBoxX && inBoxY) || i.now < state.nudgeUntil) return { state: { ...state, mode }, arrow: null };
  return nudged(centre(!inBoxX, !inBoxY));
};
