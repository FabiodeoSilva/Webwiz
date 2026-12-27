// The camera (extension doc, Section 5.10, as amended by S1 round 1, ruling 2, which
// amends ADR-007's camera row). It follows the wizard continuously: a critically
// damped spring keeps the wizard's centre about 40% from the top of the screen, with
// a look-ahead below it while it falls, and no stepping. Horizontally the same spring
// brings the wizard back to the middle once it leaves the middle 60% of the screen.
// The page still scrolls natively: if the player scrolls, the camera detaches and an
// arrow at the screen edge points to the wizard, until the wizard comes back into the
// middle of the screen from outside it or the player presses recenter. With reduced
// motion the camera only moves, instantly, when the wizard leaves the middle 60%.
// Pure: the game passes in what it measured and applies the plan.

export type Box = { x: number; y: number; w: number; h: number };
export type Viewport = { scrollX: number; scrollY: number; width: number; height: number };

/** A spring's position (the scroll it holds, document px) and velocity (px/s). */
type Spring = { at: number; v: number };

export type CameraState = {
  mode: "attached" | "detached";
  /** The springs, once following (null: start from the page's scroll). */
  x: Spring | null;
  y: Spring | null;
  /** Where the horizontal spring is headed (it moves only when the wizard leaves the middle). */
  targetX: number | null;
  /** The wizard was in the middle 60% of the screen last frame (re-attaching needs it to come back in). */
  inBox: boolean;
};
export const initialCamera: CameraState = { mode: "attached", x: null, y: null, targetX: null, inBox: true };

export type CameraInput = {
  /** The wizard, in document coordinates. */
  wizard: Box;
  /** Its vertical speed, px/s (down is positive): a fall looks ahead. */
  wizardVy: number;
  view: Viewport;
  doc: { width: number; height: number };
  /** Seconds since the last plan. */
  dt: number;
  /** The page scrolled since the last frame, by the player. */
  userScrolled: boolean;
  reducedMotion: boolean;
  recenter: boolean;
  /** The camera's values (playtest builds: the lab's Settings sheet); the shipped ones when left out. */
  tuning?: CameraTuning;
};

export type CameraPlan = {
  state: CameraState;
  scrollTo?: { left: number; top: number; behavior: "instant" };
  /** Where to draw the arrow pointing to an off-screen wizard, in screen coordinates. */
  arrow: { x: number; y: number; angle: number } | null;
};

/** Where the wizard's centre sits, as a share of the screen's height from the top. */
export const FOLLOW_AT = 0.4;
/** The spring's natural frequency, rad/s: critically damped, it comes within 2% in about 0.7 s. */
export const SPRING_OMEGA = 8;
/** A fall looks ahead by this many seconds of its speed… */
export const LOOK_AHEAD_S = 0.25;
/** …up to this share of the screen's height. */
export const LOOK_AHEAD_MAX = 0.25;
/** The middle of the screen leaves this share on each side (horizontal follow, re-attaching, reduced motion). */
export const MARGIN = 0.2;
/** The camera's values, together: what the lab's Settings sheet changes (playtest builds only). */
export type CameraTuning = { followAt: number; springOmega: number; lookAheadS: number; lookAheadMax: number; margin: number };
export const CAMERA_TUNING: CameraTuning = { followAt: FOLLOW_AT, springOmega: SPRING_OMEGA, lookAheadS: LOOK_AHEAD_S, lookAheadMax: LOOK_AHEAD_MAX, margin: MARGIN };
/** The arrow's distance from the screen edge. */
const ARROW_INSET = 24;
/** Longest step a spring takes at once, s (a long pause shouldn't fling it). */
const MAX_DT = 0.1;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** One exact step of a critically damped spring toward `target`. */
const springStep = (s: Spring, target: number, dt: number, w: number): Spring => {
  const e = s.at - target;
  const k = s.v + w * e;
  const decay = Math.exp(-w * dt);
  return { at: target + (e + k * dt) * decay, v: (s.v - w * k * dt) * decay };
};

export const planCamera = (state: CameraState, i: CameraInput): CameraPlan => {
  const { followAt, springOmega, lookAheadS, lookAheadMax, margin } = i.tuning ?? CAMERA_TUNING;
  const cx = i.wizard.x + i.wizard.w / 2;
  const cy = i.wizard.y + i.wizard.h / 2;
  const v = i.view;
  const maxLeft = Math.max(0, i.doc.width - v.width);
  const maxTop = Math.max(0, i.doc.height - v.height);
  const inBoxX = cx >= v.scrollX + v.width * margin && cx <= v.scrollX + v.width * (1 - margin);
  const inBoxY = cy >= v.scrollY + v.height * margin && cy <= v.scrollY + v.height * (1 - margin);
  const inBox = inBoxX && inBoxY;
  const onScreen = cx >= v.scrollX && cx <= v.scrollX + v.width && cy >= v.scrollY && cy <= v.scrollY + v.height;
  const centreX = clamp(cx - v.width / 2, 0, maxLeft);
  const followY = clamp(cy - v.height * followAt, 0, maxTop);
  const detachedPlan = (): CameraPlan => {
    const next: CameraState = { ...initialCamera, mode: "detached", inBox };
    if (onScreen) return { state: next, arrow: null };
    // From the screen's centre toward the wizard, stopped at the edge.
    const dx = cx - (v.scrollX + v.width / 2);
    const dy = cy - (v.scrollY + v.height / 2);
    const angle = Math.atan2(dy, dx);
    const halfW = v.width / 2 - ARROW_INSET;
    const halfH = v.height / 2 - ARROW_INSET;
    const scale = Math.min(halfW / Math.max(Math.abs(dx), 1e-9), halfH / Math.max(Math.abs(dy), 1e-9));
    return { state: next, arrow: { x: Math.round(v.width / 2 + dx * scale), y: Math.round(v.height / 2 + dy * scale), angle } };
  };
  const scrollIfMoved = (next: CameraState, left: number, top: number): CameraPlan =>
    left !== v.scrollX || top !== v.scrollY ? { state: next, scrollTo: { left, top, behavior: "instant" }, arrow: null } : { state: next, arrow: null };

  // The player's own scroll detaches; the recenter key, or the wizard coming back into
  // the middle from outside, re-attaches.
  let mode = state.mode;
  if (i.recenter) mode = "attached";
  else if (i.userScrolled) mode = "detached";
  else if (mode === "detached" && inBox && !state.inBox) mode = "attached";
  if (mode === "detached") return detachedPlan();
  const fresh = state.mode === "detached" || i.recenter;

  if (i.reducedMotion) {
    // Instant, and only when the wizard leaves the middle (or on recenter).
    const next: CameraState = { ...initialCamera, inBox };
    if (!i.recenter && inBox) return { state: next, arrow: null };
    const left = i.recenter || !inBoxX ? Math.round(centreX) : v.scrollX;
    const top = i.recenter || !inBoxY ? Math.round(followY) : v.scrollY;
    return scrollIfMoved(next, left, top);
  }

  const dt = clamp(i.dt, 0, MAX_DT);
  const lookAhead = i.wizardVy > 0 ? Math.min(i.wizardVy * lookAheadS, v.height * lookAheadMax) : 0;
  const targetY = clamp(followY + lookAhead, 0, maxTop);
  const keepX = state.targetX ?? v.scrollX;
  const targetX = i.recenter || !inBoxX ? centreX : fresh ? v.scrollX : keepX;
  // Where the page is not where the camera left it, something else scrolled it (a link
  // to a section, find in page, a page script): the spring starts again from there.
  const resume = (spring: Spring | null, scroll: number): Spring =>
    !fresh && spring && Math.abs(Math.round(spring.at) - scroll) <= 1 ? spring : { at: scroll, v: 0 };
  const startX = resume(state.x, v.scrollX);
  const startY = resume(state.y, v.scrollY);
  const sx = springStep(startX, targetX, dt, springOmega);
  const sy = springStep(startY, targetY, dt, springOmega);
  const x = { at: clamp(sx.at, 0, maxLeft), v: sx.v };
  const y = { at: clamp(sy.at, 0, maxTop), v: sy.v };
  return scrollIfMoved({ mode: "attached", x, y, targetX, inBox }, Math.round(x.at), Math.round(y.at));
};
