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
};

export const DEFAULT_PROP_PHYSICS: PropPhysics = {
  density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 },
  friction: 0.6,
  restitution: 0,
  throwSpeedMax: 1400,
  throwSpin: 6,
  staticMarginPx: 160,
  maxStaticBodies: 300,
  maxDynamicProps: 30,
  hitSpeedMin: 150,
};

/**
 * Live pieces (docs/plans/physics.md, P1): words near the wizard as dynamic bodies,
 * welded to the page and to their neighbours. A weld breaks when the force it holds
 * exceeds its strength; a word whose page weld breaks leaves the page through the
 * grab path. Mass is ink area × the kind's density (PropPhysics.density).
 */
export type PiecePhysics = {
  /** Live pieces at most (the dynamic-body budget, extension doc §9; measured in P1). */
  maxPieces: number;
  /** The zone around the wizard's centre whose words are live: half-width and half-height, px. */
  zoneHalfW: number;
  zoneHalfH: number;
  /** The zone is read again once the wizard is this far from where it was last read, px. */
  zoneMovePx: number;
  /**
   * A page weld holds this many times its piece's weight; its torque limit is that ×
   * half the piece's width. A word breaks free at no less than this × gravity × one
   * step (10: about 370 px/s), so it also sets how gently a freed word can leave.
   */
  pageWeld: number;
  /** A neighbour bond's stiffness and damping (two springs across the gap): it passes a blow on over a few steps. */
  neighbourHz: number;
  neighbourDamping: number;
  /** A neighbour weld holds this many times the lighter piece's weight. */
  neighbourWeld: number;
  /** Intra-word grapheme bonds are stronger than spacing bonds. */
  glyphWeld: number;
  /** Clamp a tiny glyph's applied strike speed and readable angular speed. */
  glyphStrikeSpeedMax: number;
  glyphSpinMax: number;
  /** P3 shares maxPieces with glyphs; cap strip allocation independently. */
  maxRulePieces: number;
  stripChunkPx: number;
  stripWeld: number;
  stripStrikeScale: number;
  /** Two words on a line are neighbours when the gap between them is at most this many em. */
  neighbourGapEm: number;
  /** The X kick's impulse on the piece it meets, kg·px/s, along the facing and this share upward. */
  kickImpulse: number;
  kickLift: number;
  /**
   * A hard landing: a drop from at least this high, px (from the top of the fall to
   * the feet), strikes the piece under the middle of his feet. The controller caps a
   * fall at 1100 px/s, which a double jump (about 235 px) already reaches, so the
   * height, not the speed, tells a hard landing from an ordinary one.
   */
  hardLandingDropPx: number;
  /** A hard landing's impulse, kg·px/s, at hardLandingDropPx; it grows with the square root of the drop, to twice that. */
  landingImpulse: number;
  /** Ordinary jumps still use drop height; require a closing downward speed as well. */
  landingSpeedMin: number;
  /** Fast text ledge catch: closing speed, downward load, reach inside the contact edge. */
  ledgeSpeedMin: number;
  ledgeImpulse: number;
  ledgeStrikeReachPx: number;
  /** Fraction of pre-contact vertical speed retained when the contacted material actually fails. */
  collapseRetention: number;
  /** Maximum mass of new ephemeral material pickups, kg in the existing wrapper. */
  maxCarryMass: number;
  /**
   * A prop meeting a live word at least this fast, px/s, strikes it: the word takes the
   * same bounded normal impulse the prop gives up. Slower (a prop put down, dropped
   * from the hand, about 660 px/s), it passes over the word and lands on the line as
   * before: words are no resting surface, so props still settle and make reactions.
   */
  propStrikeSpeed: number;
};

export const DEFAULT_PIECE_PHYSICS: PiecePhysics = {
  maxPieces: 60,
  zoneHalfW: 260,
  zoneHalfH: 120,
  zoneMovePx: 80,
  pageWeld: 10,
  neighbourHz: 6,
  neighbourDamping: 0.7,
  neighbourWeld: 6,
  glyphWeld: 8,
  glyphStrikeSpeedMax: 1600,
  glyphSpinMax: 3,
  maxRulePieces: 24,
  stripChunkPx: 24,
  stripWeld: 7,
  stripStrikeScale: 0.06,
  neighbourGapEm: 1,
  kickImpulse: 512,
  kickLift: 0.35,
  hardLandingDropPx: 270,
  landingImpulse: 330,
  landingSpeedMin: 800,
  ledgeSpeedMin: 900,
  ledgeImpulse: 330,
  ledgeStrikeReachPx: 7,
  collapseRetention: 0.75,
  maxCarryMass: 12,
  propStrikeSpeed: 800,
};
