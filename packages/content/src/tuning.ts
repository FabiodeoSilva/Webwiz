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
  /** Speed when a direction is first held, px/s. */
  walkSpeed: number;
  /** Top speed, px/s, reached after runRampTime of holding a direction. */
  runSpeed: number;
  /** Seconds of holding one direction to go from walkSpeed to runSpeed. */
  runRampTime: number;
  groundAccel: number; // px/s²
  airAccel: number; // px/s²
  groundFriction: number; // px/s², slowing with no input on the ground
  gravity: number; // px/s²
  /**
   * The steepest surface he stands on, degrees from flat (ADR-024 decision 3; the ruling on
   * ADR-029's support angle). One value for the controller and the solver's support: a contact
   * whose normal is within it of up holds him. Always MAX_SLOPE_DEG: not a slider.
   */
  maxSlopeDeg: number;
  /** Gravity is multiplied by this while falling (S1 round 1: falls feel heavier than rises). */
  fallGravityMultiplier: number;
  jumpSpeed: number; // px/s, upward
  /** Upward speed is multiplied by this when jump is released early (variable jump height). */
  jumpCut: number;
  maxFallSpeed: number; // px/s
  coyoteTime: number; // s after leaving a ledge that a jump still works
  jumpBuffer: number; // s before landing that a jump press is remembered
  /** Preset C: while falling faster than this, line platforms are passed through. */
  fallThroughSpeed: number; // px/s
  /** Extra jumps in the air before landing again (0: none; a double jump is 1). */
  airJumps: number;
  /** The middle part of the wizard's width that must stand on something where a hole cuts a surface: narrower gaps are walked over (ADR-023). */
  holeFeetFraction: number;
  /** Seconds a thrown prop rests before it floats home and its hole heals (ADR-023: once the hole is clear). */
  healAfter: number;
  /** Top fall speed while holding toward a wall in the air, px/s (ADR-025: wall slide). */
  wallSlideSpeed: number;
  /** Speed of the kick off a wall, px/s (ADR-025: wall jump). */
  wallJumpSpeed: number;
  /** The kick's angle above the horizontal, degrees, away from the wall. */
  wallJumpAngle: number;
  /** Seconds after a wall jump that sideways input is ignored and the same wall can't be caught again. */
  wallJumpLock: number;
  /** How far beside a ledge his side may be and still catch it as he falls past, px (ADR-025: ledge reach). */
  ledgeReach: number;
  /** Seconds after letting go of a ledge (down) that no ledge is caught. */
  ledgeLetGoLock: number;
  /** Top speed while Shift is held on the ground, and in the air after a sprinting jump, px/s (ADR-025, B4). */
  sprintSpeed: number;
  /** Top speed while crouched (C), px/s. */
  crouchSpeed: number;
  /** The wizard's height while crouched or sliding, px; his feet stay put. */
  crouchHeight: number;
  /** How fast a slide slows, px/s²; it ends at crouchSpeed (slide distance = (sprint² − crouch²) / 2 × this). */
  slideFriction: number;
  /** M3 combat prototype: bugs. At most this many at once (on screen and off). */
  bugMax: number;
  /** A new bug every this many seconds, while there are fewer than bugMax, s. */
  bugSpawnEvery: number;
  /** Bugs spawn on lines in view at most this far from the wizard, px (and despawn past twice it). */
  bugSpawnRange: number;
  /** A bug's crawl, px/s. */
  bugSpeed: number;
  /** A bug's crawl toward the wizard when he's on its line, px/s. */
  bugChaseSpeed: number;
  /** The wizard's hearts: a bug's touch costs one; at zero he's bugged out. */
  hearts: number;
  /** After a hit, how long another can't land, s. */
  hurtInvulnerable: number;
  /** A hit knocks him away from the bug at this speed, px/s (up at 60% of it). */
  knockbackSpeed: number;
  /** A thrown prop squashes a bug when it's moving at least this fast, px/s. */
  squashSpeed: number;
  /** M3 part 2: spiders. At most this many at once (hanging, on walls, crawling, falling). */
  spiderMax: number;
  /** A new spider every this many seconds, while there are fewer than spiderMax, s. */
  spiderSpawnEvery: number;
  /** A spider's crawl up and down a wall, and along a line it hangs from, px/s. */
  spiderSpeed: number;
  /** How fast a spider lowers on its silk toward the wizard beneath it, px/s. */
  spiderDropSpeed: number;
  /** How fast it climbs its silk back up once he's gone, px/s. */
  spiderClimbSpeed: number;
  /** A spider comes after him only when at most this many lines lie between them. */
  spiderChaseLines: number;
  /** A thrown prop through a spider's silk cuts it when moving at least this fast, px/s. */
  silkCutSpeed: number;
};

/** Values for S1 (wizard 54 × 44 px per Section 5.7: his feet under a 220 px drawing, the owner's M3 ruling); round 1's rulings: fall gravity × 1.7, top speed about +30% after a 0.4 s run-up. */
/** The one support angle (the ruling on ADR-029, decision 5), degrees: controller and contract. */
export const MAX_SLOPE_DEG = 50;
/** Text runs at least this tall, px, stand on their ink, not the font's box (extension doc, Section 5.5, amended): headings and display text. */
export const INK_TRIM_MIN_PX = 24;

export const DEFAULT_TUNING: Tuning = {
  maxSlopeDeg: MAX_SLOPE_DEG,
  density: "A",
  wizardWidth: 54,
  wizardHeight: 44,
  walkSpeed: 220,
  runSpeed: 290, // +32%: "about 30%", on the panel slider's 10 px/s steps
  runRampTime: 0.4,
  groundAccel: 2400,
  airAccel: 1400,
  groundFriction: 2600,
  gravity: 2200,
  fallGravityMultiplier: 1.7,
  jumpSpeed: 720,
  jumpCut: 0.45,
  maxFallSpeed: 1100,
  coyoteTime: 0.1,
  jumpBuffer: 0.12,
  fallThroughSpeed: 650,
  airJumps: 1,
  holeFeetFraction: 0.6,
  healAfter: 25,
  wallSlideSpeed: 160,
  wallJumpSpeed: 760,
  wallJumpAngle: 60,
  wallJumpLock: 0.12,
  ledgeReach: 10,
  ledgeLetGoLock: 0.25,
  sprintSpeed: 420,
  crouchSpeed: 110,
  crouchHeight: 26,
  slideFriction: 500, // from sprint speed to crouch speed in about 160 px
  bugMax: 5,
  bugSpawnEvery: 2,
  bugSpawnRange: 500,
  bugSpeed: 45,
  bugChaseSpeed: 90,
  hearts: 3,
  hurtInvulnerable: 1.2,
  knockbackSpeed: 380,
  squashSpeed: 250,
  spiderMax: 2,
  spiderSpawnEvery: 6,
  spiderSpeed: 40,
  spiderDropSpeed: 160,
  spiderClimbSpeed: 70,
  spiderChaseLines: 2,
  silkCutSpeed: 120,
};

/** The numeric tuning values, in the order the S1 tuning panel lists them. */
export const TUNING_FIELDS = [
  "runSpeed",
  "walkSpeed",
  "runRampTime",
  "groundAccel",
  "airAccel",
  "groundFriction",
  "gravity",
  "fallGravityMultiplier",
  "jumpSpeed",
  "jumpCut",
  "maxFallSpeed",
  "coyoteTime",
  "jumpBuffer",
  "fallThroughSpeed",
  "airJumps",
  "holeFeetFraction",
  "healAfter",
  "wallSlideSpeed",
  "wallJumpSpeed",
  "wallJumpAngle",
  "wallJumpLock",
  "ledgeReach",
  "ledgeLetGoLock",
  "sprintSpeed",
  "crouchSpeed",
  "crouchHeight",
  "slideFriction",
  "bugMax",
  "bugSpawnEvery",
  "bugSpawnRange",
  "bugSpeed",
  "bugChaseSpeed",
  "hearts",
  "hurtInvulnerable",
  "knockbackSpeed",
  "squashSpeed",
  "spiderMax",
  "spiderSpawnEvery",
  "spiderSpeed",
  "spiderDropSpeed",
  "spiderClimbSpeed",
  "spiderChaseLines",
  "silkCutSpeed",
  "wizardWidth",
  "wizardHeight",
] as const satisfies readonly (keyof Tuning)[];

export type TuningField = (typeof TUNING_FIELDS)[number];

/** Slider ranges for the S1 tuning panel: wide enough to explore, narrow enough to stay playable. */
export const TUNING_RANGES: Readonly<Record<TuningField, { min: number; max: number; step: number }>> = {
  runSpeed: { min: 60, max: 600, step: 10 },
  walkSpeed: { min: 60, max: 600, step: 10 },
  runRampTime: { min: 0, max: 2, step: 0.05 },
  groundAccel: { min: 200, max: 8000, step: 100 },
  airAccel: { min: 200, max: 8000, step: 100 },
  groundFriction: { min: 200, max: 8000, step: 100 },
  gravity: { min: 400, max: 6000, step: 50 },
  fallGravityMultiplier: { min: 1, max: 3, step: 0.05 },
  jumpSpeed: { min: 200, max: 1600, step: 10 },
  jumpCut: { min: 0.1, max: 1, step: 0.05 },
  maxFallSpeed: { min: 200, max: 3000, step: 50 },
  coyoteTime: { min: 0, max: 0.3, step: 0.01 },
  jumpBuffer: { min: 0, max: 0.3, step: 0.01 },
  fallThroughSpeed: { min: 100, max: 2000, step: 25 },
  airJumps: { min: 0, max: 3, step: 1 },
  holeFeetFraction: { min: 0.1, max: 1, step: 0.05 },
  healAfter: { min: 2, max: 60, step: 1 },
  wallSlideSpeed: { min: 20, max: 1100, step: 10 },
  wallJumpSpeed: { min: 200, max: 1600, step: 10 },
  wallJumpAngle: { min: 20, max: 85, step: 1 },
  wallJumpLock: { min: 0, max: 0.4, step: 0.01 },
  ledgeReach: { min: 0, max: 40, step: 1 },
  ledgeLetGoLock: { min: 0, max: 1, step: 0.01 },
  sprintSpeed: { min: 100, max: 900, step: 10 },
  crouchSpeed: { min: 20, max: 300, step: 10 },
  crouchHeight: { min: 12, max: 44, step: 1 },
  slideFriction: { min: 100, max: 3000, step: 50 },
  bugMax: { min: 0, max: 5, step: 1 },
  bugSpawnEvery: { min: 0.5, max: 10, step: 0.5 },
  bugSpawnRange: { min: 150, max: 1200, step: 50 },
  bugSpeed: { min: 10, max: 200, step: 5 },
  bugChaseSpeed: { min: 10, max: 300, step: 5 },
  hearts: { min: 1, max: 9, step: 1 },
  hurtInvulnerable: { min: 0.2, max: 3, step: 0.1 },
  knockbackSpeed: { min: 0, max: 900, step: 20 },
  squashSpeed: { min: 0, max: 800, step: 10 },
  spiderMax: { min: 0, max: 4, step: 1 },
  spiderSpawnEvery: { min: 1, max: 30, step: 1 },
  spiderSpeed: { min: 5, max: 200, step: 5 },
  spiderDropSpeed: { min: 20, max: 600, step: 10 },
  spiderClimbSpeed: { min: 10, max: 400, step: 10 },
  spiderChaseLines: { min: 0, max: 6, step: 1 },
  silkCutSpeed: { min: 0, max: 800, step: 10 },
  wizardWidth: { min: 10, max: 80, step: 1 },
  wizardHeight: { min: 24, max: 80, step: 1 },
};
