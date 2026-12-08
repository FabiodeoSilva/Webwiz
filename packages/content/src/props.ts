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
