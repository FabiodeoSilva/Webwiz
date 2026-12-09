// Movement tuning (extension doc, Sections 5.7 and 14, spike S1). Data only:
// the sim takes these values as input; the S1 tuning panel changes them live,
// and the numbers S1 settles on are recorded here.
// Units: CSS pixels and seconds, in document coordinates (Section 5.5).

export type PlatformDensity = "A" | "B" | "C";

export type Tuning = {
  /** A: visible surfaces (the default); B: block tops; C: every line, fall-through at speed. B and C are the semantic mode (Section 5.5). */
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
  density: "A",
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

/** The numeric tuning values, in the order the S1 tuning panel lists them. */
export const TUNING_FIELDS = [
  "runSpeed",
  "groundAccel",
  "airAccel",
  "groundFriction",
  "gravity",
  "jumpSpeed",
  "jumpCut",
  "maxFallSpeed",
  "coyoteTime",
  "jumpBuffer",
  "fallThroughSpeed",
  "wizardWidth",
  "wizardHeight",
] as const satisfies readonly (keyof Tuning)[];

export type TuningField = (typeof TUNING_FIELDS)[number];

/** Slider ranges for the S1 tuning panel: wide enough to explore, narrow enough to stay playable. */
export const TUNING_RANGES: Readonly<Record<TuningField, { min: number; max: number; step: number }>> = {
  runSpeed: { min: 60, max: 600, step: 10 },
  groundAccel: { min: 200, max: 8000, step: 100 },
  airAccel: { min: 200, max: 8000, step: 100 },
  groundFriction: { min: 200, max: 8000, step: 100 },
  gravity: { min: 400, max: 6000, step: 50 },
  jumpSpeed: { min: 200, max: 1600, step: 10 },
  jumpCut: { min: 0.1, max: 1, step: 0.05 },
  maxFallSpeed: { min: 200, max: 3000, step: 50 },
  coyoteTime: { min: 0, max: 0.3, step: 0.01 },
  jumpBuffer: { min: 0, max: 0.3, step: 0.01 },
  fallThroughSpeed: { min: 100, max: 2000, step: 25 },
  wizardWidth: { min: 10, max: 40, step: 1 },
  wizardHeight: { min: 24, max: 80, step: 1 },
};
