// P2 B2: "Friction values from the material records hold in a slide test." A loose word slid
// along a line, with no spin, stops after v² / (2·μ·g), where μ is Planck's mix of the word's
// material friction and the line's, √(μ_word · μ_line).
import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { createPhysics, type FractureGate, type NewAtom } from "../src/index.js";
import { defaultMatterMaterial } from "../src/matter.js";
import { level } from "./support/movement.js";

const LINE_FRICTION = 0.6;
const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: LINE_FRICTION, restitution: 0, throwSpeedMax: 1400, throwSpin: 0, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const PIECES: PiecePhysics = { maxPieces: 200, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720,
  neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6, maxSpinRadS: 8 };
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const G = 2400, LINE = 400, SPEED = 300;

/** Slides a loose four-letter word of material friction `mu` at SPEED px/s; returns how far it went (px). */
const slide = (mu: number, dir = 1) => {
  const lv = level({ width: 4000, height: 1000, platforms: [{ x0: 100, x1: 3900, y: LINE, blockId: 0, charStart: 0, charEnd: 4, kind: "line" }] });
  const p = createPhysics({ level: lv, physics: PROPS, gravityPx: G, rng: seededRng(1), pieces: PIECES });
  const material = { ...defaultMatterMaterial(PROPS, PIECES), friction: mu };
  const atoms: NewAtom[] = [0, 1, 2, 3].map((i) => ({ key: `k${i}`, x: 2006 + i * 12, y: LINE + 9, w: 12, h: 18, material, group: "w" }));
  const id = p.addCompound(atoms)!;
  // A sideways blow on its end peels it off whole (no hinge material).
  p.strike({ from: { x: 2070, y: LINE + 9 }, to: { x: 2047, y: LINE + 9 }, v: { x: -700, y: 0 }, mass: 1 }, open);
  expect(p.compounds().loose).toContain(id);
  // Loose and resting on the line, square, then pushed along it with no spin.
  p.placeProp(id, 2018, LINE - 9);
  for (let i = 0; i < 30; i++) p.step(open);
  const x0 = p.prop(id).x;
  p.throwProp(id, dir * SPEED, 0);
  for (let i = 0; i < 240; i++) p.step(open);
  return Math.abs(p.prop(id).x - x0);
};
const expected = (mu: number) => SPEED ** 2 / (2 * Math.sqrt(mu * LINE_FRICTION) * G);

describe("B2: friction from the material record", () => {
  it("a word slides v² / (2·μ·g) before it stops, within 10%, for two materials; the slipperier goes further", () => {
    for (const mu of [0.6, 0.15]) {
      const d = slide(mu);
      expect(Math.abs(d - expected(mu)) / expected(mu)).toBeLessThan(0.1);
    }
    expect(slide(0.15)).toBeGreaterThan(slide(0.6) * 1.8);
  });
  it("mirrored, the same distance", () => {
    expect(Math.abs(slide(0.3, -1) - slide(0.3, 1))).toBeLessThan(0.5);
  });
});
