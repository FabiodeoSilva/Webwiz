// Movement tuning (extension doc, Sections 5.7 and 14, spike S1). Data only:
// the sim takes these values as input; the S1 tuning panel changes them live,
// and the numbers S1 settles on are recorded here.
// Units: CSS pixels and seconds, in document coordinates (Section 5.5).

export type PlatformDensity = "A" | "B" | "C";

export type Tuning = {
  /** A: every line; B: block tops; C: every line, fall-through at speed (Section 5.5). */
  density: PlatformDensity;
  wizardWidth: number;
  wizardHeight: number;
  runSpeed: number; // px/s
  groundAccel: number; // px/s²
  airAccel: number; // px/s²
  groundFriction: number; // px/s², slowing with no input on the ground
  gravity: number; // px/s²
  jumpSpeed: number; // px/s, upward
  /** Upward speed is multiplied by this when jump is released early (variable jump height). */
  jumpCut: number;
  maxFallSpeed: number; // px/s
  coyoteTime: number; // s after leaving a ledge that a jump still works
  jumpBuffer: number; // s before landing that a jump press is remembered
  /** Preset C: while falling faster than this, line platforms are passed through. */
  fallThroughSpeed: number; // px/s
};

/** Starting values for S1 (wizard 18 × 44 px per Section 5.7; the rest to be tuned). */
export const DEFAULT_TUNING: Tuning = {
  density: "B",
  wizardWidth: 18,
  wizardHeight: 44,
  runSpeed: 220,
  groundAccel: 2400,
  airAccel: 1400,
  groundFriction: 2600,
  gravity: 2200,
  jumpSpeed: 720,
  jumpCut: 0.45,
  maxFallSpeed: 1100,
  coyoteTime: 0.1,
  jumpBuffer: 0.12,
  fallThroughSpeed: 650,
};
