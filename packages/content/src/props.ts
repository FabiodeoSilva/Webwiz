// Prop physics (extension doc, Section 5.8). Data only: the sim takes these as
// input, the game passes them in. Units: CSS pixels, seconds; density in kg/m²,
// so a prop's mass is its area × the density for its kind (32 px = 1 m).

export type PropKind = "heading" | "image" | "link" | "word" | "crate";

export type PropPhysics = {
  /** Areal density per kind, kg/m². */
  density: Record<PropKind, number>;
  friction: number;
  /**
   * Bounciness, 0–1. Keep it 0 while props fall with the wizard's gravity: that
   * adds 1.15 m/s per step, over Box2D's 1 m/s restitution threshold, so any
   * bounce would re-apply on every step and no prop would ever come to rest.
   */
  restitution: number;
  /** Fastest throw, px/s; the ADR-001 speed cap (511 em/s) still applies on top. */
  throwSpeedMax: number;
  /** Spin a throw adds, up to ± this, rad/s (drawn from the seeded generator). */
  throwSpin: number;
  /** Static bodies are kept for Level geometry within this many px of a prop. */
  staticMarginPx: number;
  /** Section 5.8: at most this many static bodies, and this many dynamic props. */
  maxStaticBodies: number;
  maxDynamicProps: number;
  /**
   * A flying prop's contact with a platform or solid is a hit (a reaction on the
   * element, ADR-021) when it closes on it at least this fast, px/s.
   */
  hitSpeedMin: number;
  /**
   * An impact on a loose compound needs a real gap (P3 B2, architect on #327): the two were
   * apart by more than this within the last `impactGapSteps` steps before closing, px. Closer,
   * it's a steady contact: spread over the touching atoms, and it can't make the letters' axial
   * yield. The solver's rebound under a heavy load re-touches within a pixel or two. Absent: any
   * contact that begins may be an impact (P2's behaviour).
   */
  impactGapPx?: number;
  /** How many steps back a gap counts, for `impactGapPx`. */
  impactGapSteps?: number;
  /**
   * Jay's body is at rest below this speed, px/s (#271). The controller can report a hair of speed
   * while he stands still on a prop; given to his kinematic body, the solver moved it and he was
   * teleported back, and Planck wakes what it teleports and what touches it, so a letter leaning on
   * him never slept. Standing on a letter he rides it at about 0.35 px/s: 1 px/s is far below what
   * the eye sees.
   */
  jayRestSpeedPx: number;
  /** Positions of his body closer than this are the same place, px (0.05: what a ride at jayRestSpeedPx moves in 3 steps); he is moved only when farther. */
  jaySamePlacePx: number;
};

export const DEFAULT_PROP_PHYSICS: PropPhysics = {
  density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 },
  friction: 0.6,
  restitution: 0,
  throwSpeedMax: 1400,
  throwSpin: 6,
  staticMarginPx: 160,
  maxStaticBodies: 300,
  maxDynamicProps: 150,
  hitSpeedMin: 150,
  impactGapPx: 4,
  impactGapSteps: 8,
  jayRestSpeedPx: 1,
  jaySamePlacePx: 0.05,
};

/** Jay meets matter (ADR-029, decision 9): data the owner tunes by playing. */
export type JayMatter = {
  /** His mass: his weight, jayMassKg × g, presses what he stands on at his feet (decision 5); a strike's impulse J moves him by J / jayMassKg (decision 7). */
  jayMassKg: number;
  /** What he can push at full walking speed: a body of mass M slows him to v_walk × min(1, pushMassKg / M) (decision 6). */
  pushMassKg: number;
  /** A body over strainFactor × pushMassKg doesn't move: he stops, and strains (decision 6). */
  strainFactor: number;
  /** A body under him supports him only while it moves slower than this, px/s (decision 5). */
  supportSpeed: number;
  /** A strike over this impulse, N·s, is a hit (the M3 hit reaction); under it, only knockback (decision 7). */
  hitImpulse: number;
  /**
   * Once a push caps his speed, the cap holds this many steps while he keeps walking the same
   * way (ADR-029 decision 6, amended): the contact reports only on the steps he moves.
   */
  pushGraceSteps: number;
  /**
   * Carrying (point 10): from pushMassKg to the carry limit (strainFactor × pushMassKg) held mass
   * slows his run linearly to this share of it, and lowers his jump to `carryJumpFloor` of its
   * height. Floors: never less, so he's never stuck. Up to pushMassKg nothing changes.
   */
  carryRunFloor: number;
  carryJumpFloor: number;
};

/** ADR-029's starting values; hitImpulse is the builder's (a thrown full-weight prop is a hit, a thrown word isn't). */
export const DEFAULT_JAY_MATTER: JayMatter = { jayMassKg: 70, pushMassKg: 32, strainFactor: 3, supportSpeed: 30, hitImpulse: 200, pushGraceSteps: 6, carryRunFloor: 0.6, carryJumpFloor: 0.75 };

/** The seven, in the playtest panel's order (P2 playtest α: the owner tunes them). */
export const JAY_MATTER_FIELDS = ["jayMassKg", "pushMassKg", "strainFactor", "supportSpeed", "hitImpulse", "carryRunFloor", "carryJumpFloor"] as const satisfies readonly (keyof JayMatter)[];

/** Slider ranges for the playtest panel. */
export const JAY_MATTER_RANGES: Readonly<Record<keyof JayMatter, { min: number; max: number; step: number }>> = {
  jayMassKg: { min: 20, max: 200, step: 5 },
  pushMassKg: { min: 2, max: 150, step: 2 },
  strainFactor: { min: 1, max: 10, step: 0.5 },
  supportSpeed: { min: 0, max: 200, step: 5 },
  hitImpulse: { min: 20, max: 1000, step: 10 },
  pushGraceSteps: { min: 0, max: 30, step: 1 },
  carryRunFloor: { min: 0.2, max: 1, step: 0.05 },
  carryJumpFloor: { min: 0.2, max: 1, step: 0.05 },
};

/**
 * Throwing (ADR-029 point 10): every prop's launch is scaled by throwFactor, min(1, √(fullSpeedKg / mass)).
 * Up to fullSpeedKg (his push limit, pushMassKg) it leaves at full speed; above, at equal energy:
 * slower, landing closer, with more momentum.
 */
export const THROW = { fullSpeedKg: 32 } as const;

/** P4 image preview: one Wizard carrying capacity and throw energy budget.
 * With image density 2, 96 kg = 49,152 visible CSS px² (256 × 192 px).
 * This is gameplay tuning, not a claim about real-world image mass. */
/**
 * P3 B1, rules as matter: a horizontal rule is a row of segments along its painted length, about
 * `segmentPx` each, 2 to `maxSegments` of them. They are one group (L3, as a word's letters): the
 * page holds the rule, peeling it from the blow's end with the hinge rule (P2 B2), and the
 * segments weld to each other. Mass and both strengths come from the painted thickness: mass and
 * attachment by area, a weld by its segments' mass times their thickness, so a weld grows with the
 * square of it.
 *
 * Each rule is made of one of `materials`, picked by a stable hash of its element (the same rule
 * is always the same material), with `weight` its share of the page's rules:
 * - `cohesionSpeed`: weld strength, on the run's bending scale (load × px of lever, contact.ts).
 * - `crackCarry`: brittleness, the share of the load that runs on past a break (0: one break).
 * - `flaw`: each weld is ± this share weaker or stronger, by a hash of its place: breaks land
 *   where the rule is weak, not at equal parts.
 * - `hinges` (P3 B3): whether a break may leave it hanging (the hinge rule, P2 B2; a frame's
 *   corner). Glass doesn't: it snaps clean and falls.
 * Calibrated on Jay's kick (apps/extension/test/rules-matter.test.ts).
 */
export type RuleMaterialName = "glass" | "wood" | "wire";
/** `hinges` (P3 B3): a broken weld or corner of it can become a hinge; glass snaps clean and falls. */
export type RuleMaterialSpec = { weight: number; cohesionSpeed: number; crackCarry: number; flaw: number; hinges: boolean };
export const RULE_MATERIAL = {
  segmentPx: 24,
  maxSegments: 16,
  materials: {
    /** Brittle: a kick shatters it into several uneven pieces. */
    glass: { weight: 3, cohesionSpeed: 400_000, crackCarry: 0.6, flaw: 0.6, hinges: false },
    /** Tough: snaps in one place, two or three pieces; thick, it holds and hangs. */
    wood: { weight: 5, cohesionSpeed: 1_000_000, crackCarry: 0.25, flaw: 0.3, hinges: true },
    /** Flexible: a kick rarely breaks it; it comes off whole and hangs. */
    wire: { weight: 2, cohesionSpeed: 6_000_000, crackCarry: 0, flaw: 0.1, hinges: true },
  } satisfies Record<RuleMaterialName, RuleMaterialSpec>,
} as const;

export const IMAGE_MATERIAL = {
  carryLimitKg: 96,
  /** Whole-cohort fracture threshold per kg; provisional brittle image material. */
  fractureSpeed: 6,
} as const;

/**
 * Live pieces (docs/plans/physics.md, P1 under the laws L1–L8): the plain words near the
 * wizard. A run of neighbouring words is one compound body, one fixture per word (an
 * atom). Each atom is attached to the page; neighbouring atoms cohere. A strike (a kick,
 * a landing, a thrown prop) is an impulse along the contact normal: the struck atom's
 * attachment takes what it can, the rest travels along the run through cohesion, and a
 * boundary whose bending moment is over its strength splits. A part with no attachment
 * left is loose: the same body, now dynamic. Mass is ink area × PropPhysics.density.word.
 */
export type PiecePhysics = {
  /** Live (attached) words at most: the live zone. */
  maxPieces: number;
  /** The zone around the wizard's centre whose words are live: half-width and half-height, px. */
  zoneHalfW: number;
  zoneHalfH: number;
  /** The zone is read again once the wizard is this far from where it was last read, px. */
  zoneMovePx: number;
  /**
   * An atom's attachment holds an impulse up to its mass × this, px/s: a blow that would
   * launch the word faster than this frees it. Light props dropped or put down (≤ about
   * 700 px/s) don't; thrown ones (up to 1,400 px/s) do.
   */
  attachSpeed: number;
  /** A boundary between two atoms holds a bending moment up to the lighter one's mass × this × its height, (px/s)·px. */
  cohesionSpeed: number;
  /** A word smaller than this ink area, px², is as strong as one this size (a floor: tiny words aren't paper). */
  minAreaPx2: number;
  /** B2: the last attachment edge a blow peels becomes a hinge to the page (P2.md, the ruling on peeling). */
  weldBreaksTo?: "hinge";
  /**
   * B2: the hinge's friction, as a share of the hanging body's own weight about its pivot
   * (m·g·d): its swing dies out and it comes to rest. 0 or absent: a frictionless pivot.
   */
  hingeFriction?: number;
  /**
   * B2: how far a hinge lets its word turn either way from where it first hung, rad (owner,
   * 2026-12-29: a hinge swung 367°). Absent: a free pivot.
   */
  hingeLimit?: number;
  /**
   * B2, the architect on #305 (an overloaded hinge gives way): a hinged word that another dynamic
   * body overlaps past the solver's tolerance this many steps in a row, while its hinge is at its
   * limit or carrying that load, comes off its hinge. Absent or 0: hinges never yield this way.
   */
  hingeYieldSteps?: number;
  /** Optional readable spin ceiling for a letter-fracture playtest (rad/s). */
  maxSpinRadS?: number;
  /** Loose glyph bonds also yield to along-word load (impulse per kg, px/s). */
  looseAxialSpeed?: number;
  /** Two words on a line cohere when the gap between them is at most this many em. */
  neighbourGapEm: number;
  /** The X kick: the boot's effective mass, kg, and speed, px/s, along the facing, this share of it upward. */
  kickMass: number;
  kickSpeed: number;
  kickLift: number;
  /** How far past the boot a kick reaches along its path, px. */
  kickReachPx: number;
  /** Strikes bounce this much (restitution) and their sideways impulse is capped at this × the normal one (friction). */
  strikeRestitution: number;
  strikeFriction: number;
  /**
   * The landing's tuning proxy (L6): the drop, px, at which the feet free the weakest
   * attachment. It sets the feet's effective mass; the strike itself is the closing
   * speed at contact, uncapped (√(2 g h) of the drop), along the surface normal.
   */
  hardLandingDropPx: number;
  /**
   * An attachment's load capacity (P2 A2 ruling on T2): the sustained impulse per step it
   * holds, N·s (a force × the step). Weight is a load, not a blow: an attachment breaks under
   * it only when the load passes this for loadBreakSteps steps in a row. Ordinary text holds at
   * least twice Jay's weight per step (70 kg × 68.75 m/s² × 1/60 s ≈ 80 N·s), so walking breaks nothing.
   */
  loadCapacity: number;
  /** Steps in a row over its load capacity before an attachment gives way. */
  loadBreakSteps: number;
};

export const DEFAULT_PIECE_PHYSICS: PiecePhysics = {
  maxPieces: 60,
  zoneHalfW: 260,
  zoneHalfH: 120,
  zoneMovePx: 80,
  attachSpeed: 900,
  cohesionSpeed: 450,
  minAreaPx2: 720,
  neighbourGapEm: 1,
  kickMass: 2,
  kickSpeed: 700,
  kickLift: 0.35,
  kickReachPx: 7,
  strikeRestitution: 0.2,
  strikeFriction: 0.6,
  hardLandingDropPx: 270,
  loadCapacity: 200,
  loadBreakSteps: 6,
};

/** The preview's surfaces (rules and paint, U3): their attachment per px of length is this area's
 * floor, as they were calibrated. Letters no longer use it (B1). */
/**
 * P3 A1, matter everywhere: a moving body far from him brings its own small zone, so a blow
 * anywhere on the page meets attached words as one beside him does. Up to `strikeZones` of them,
 * the fastest first, each of `strikePieces` words at most, around a body moving at `strikeSpeedMin`
 * px/s or more: its box, grown by `strikeMarginPx` and by where it will be in `strikeLookaheadS`
 * seconds. A zone is read again once the body would leave it within a third of that time. The
 * extension's alone: the solver never sees a zone.
 */
export type StrikeZoneTuning = {
  strikeZones: number;
  strikePieces: number;
  strikeSpeedMin: number;
  strikeMarginPx: number;
  strikeLookaheadS: number;
};
export const DEFAULT_STRIKE_ZONES: StrikeZoneTuning = { strikeZones: 2, strikePieces: 24, strikeSpeedMin: 60, strikeMarginPx: 24, strikeLookaheadS: 0.3 };

export const SURFACE_AREA_FLOOR_PX2 = DEFAULT_PIECE_PHYSICS.minAreaPx2 / 6;

/** P2 B1: letters. No floor of their own: a letter's attachment is its word's, summed over its
 * letters, and its bonds hold at the material's strength (architect's ruling on the drop chip).
 * Keep every existing live/dynamic/drawn budget; the owner tunes fracture feel. */
export const LETTER_PIECE_PHYSICS: PiecePhysics = {
  ...DEFAULT_PIECE_PHYSICS,
  maxSpinRadS: 8,
  looseAxialSpeed: 32,
  // B2 (the ruling on peeling): a word struck off the page hangs by its far end's edge.
  weldBreaksTo: "hinge",
  hingeFriction: 0.03,
  // ±170° from where it first hung (architect, 2026-12-29): room to swing through hanging straight
  // down and up the far side, and never round the pivot.
  hingeLimit: (170 * Math.PI) / 180,
  // The architect on #305: a picture lying 3 px inside a hanging word kept the pile awake for good.
  hingeYieldSteps: 15,
};
