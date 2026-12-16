import type { PiecePhysics, PropPhysics } from "@webwiz/content";

// The tests' own numbers (sim takes content's as input), equal to content's defaults today.
export const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 30, hitSpeedMin: 150 };
export const PIECES: PiecePhysics = {
  maxPieces: 200,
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
  landingSpeedMin: 800,
  ledgeSpeedMin: 900,
  ledgeImpulse: 330,
  ledgeStrikeReachPx: 7,
  collapseRetention: 0.75,
  maxCarryMass: 12,
  landingImpulse: 330,
  propStrikeSpeed: 800,
};
