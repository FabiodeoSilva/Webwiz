// P2 B1, the architect's ruling on the drop chip (L3): a letter in an intact word is not held to
// the page by itself. The word's group holds it, its attachment summed over its letters; letters
// hold to each other by bonds at their material's strength. A letter leaves only when its own bond
// breaks. Ordinary blows break nothing; a blow over the word's attachment breaks the bonds
// nearest the contact.
import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { createPhysics, groupAttachment, defaultMatterMaterial, type FractureGate, type NewAtom, type PieceEvent, type StrikeRecord } from "../src/index.js";
import { level } from "./support/movement.js";

const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const PIECES: PiecePhysics = { maxPieces: 200, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720,
  neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6 };
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const LINE = 400;

/** A six-letter word on a line, each letter 10 × 18 px; `grouped` false, with a sixth of the floor, is the letters before the ruling. */
const word = (grouped = true) => {
  const pieces = grouped ? PIECES : { ...PIECES, minAreaPx2: PIECES.minAreaPx2 / 6 };
  const lv = level({ width: 1000, height: 1000, platforms: [{ x0: 100, x1: 900, y: LINE, blockId: 0, charStart: 0, charEnd: 6, kind: "line" }] });
  const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: 2400, rng: seededRng(1), pieces });
  const keys = ["a", "b", "c", "d", "e", "f"];
  const atoms: NewAtom[] = keys.map((key, i) => ({ key, x: 305 + i * 10, y: LINE + 9, w: 10, h: 18, ...(grouped ? { group: "w" } : {}) }));
  const id = physics.addCompound(atoms)!;
  return { physics, id, keys };
};
/** Straight down onto letter c, from above. */
const onC = (speed: number, mass: number): StrikeRecord => ({ from: { x: 325, y: LINE - 20 }, to: { x: 325, y: LINE + 1 }, v: { x: 0, y: speed }, mass });
const strike = (s: ReturnType<typeof word>, r: StrikeRecord): PieceEvent[] => { s.physics.strike(r, open); return s.physics.takeEvents(); };

describe("B1: a letter is held to the page by its word (L3)", () => {
  it("the group's attachment is its letters' masses summed, at least the material floor; an ungrouped atom keeps its own", () => {
    const material = defaultMatterMaterial(PROPS, PIECES);
    const letter = (key: string, attached = true) => ({ key, mass: 0.1, h: 18, material, attached, group: "w" });
    const four = [letter("a"), letter("b"), letter("c", false), letter("d")];
    const s3 = Math.max(0.3, material.attachmentFloorKg) * 900;
    // B2: the group's attachment is the sum of its members' edges, shared by mass.
    const g = groupAttachment(four, 1);
    expect({ strength: g.strength, members: g.members }).toEqual({ strength: s3, members: [0, 1, 3] });
    g.edges.forEach((e) => expect(e).toBeCloseTo(s3 / 3, 9));
    expect(g.edges.reduce((a, b) => a + b, 0)).toBeCloseTo(s3, 9);
    const heavy = four.map((a) => ({ ...a, mass: 1 }));
    expect(groupAttachment(heavy, 0).strength).toBeCloseTo(3 * 900);
    const { group: _, ...alone } = letter("x");
    const s1 = Math.max(0.1, material.attachmentFloorKg) * 900;
    expect(groupAttachment([alone, letter("y")], 0)).toEqual({ strength: s1, members: [0], edges: [s1] });
  });

  it("a blow that would crack a letter alone cracks nothing in its word", () => {
    // The same blow on the same letters, held one by one, cracks one: the ruling's difference.
    const blowOf = onC(300, 0.4);
    expect(strike(word(false), blowOf).filter((e) => e.kind === "cracked").length).toBeGreaterThan(0);
    const s = word();
    expect(strike(s, blowOf)).toEqual([]);
    expect(s.physics.compounds().loose).toEqual([]);
  });

  it("over the word's attachment, the whole word's attachment goes at once, and only bonds next to the struck letter are cut", () => {
    const s = word();
    const events = strike(s, onC(1400, 6));
    const cracked = events.filter((e) => e.kind === "cracked").map((e) => (e as { atom: string }).atom).sort();
    expect(cracked).toEqual(s.keys);
    const cuts = events.filter((e) => e.kind === "cut").map((e) => { const c = e as { a: string; b: string }; return [c.a, c.b].sort().join(""); });
    expect(cuts.length).toBeGreaterThan(0);
    for (const c of cuts) expect(["bc", "cd"]).toContain(c);
  });
});
