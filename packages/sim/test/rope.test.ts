// P2 B2, the architect's ruling on rope: "authored data only in Season 0; nothing on the page
// creates one". An assembly may carry a rope: once loose it hangs from the page by one atom, at
// that atom's home, on a maximum distance (no stiffness), and over its strength it lets go
// with the cut, as a hinge does.
import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { PAGE, createPhysics, type FractureGate, type MatterAssembly, type NewAtom, type StrikeRecord } from "../src/index.js";
import { validMatterAssembly } from "../src/matter.js";
import { level } from "./support/movement.js";

const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const PIECES: PiecePhysics = { maxPieces: 200, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720,
  neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6, maxSpinRadS: 8 };
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const G = 2400, LINE = 400, LENGTH = 40;
const KEYS = ["a", "b", "c", "d", "e", "f"];
const HOME_A = { x: 305, y: LINE + 9 };

/** A six-letter word under a short line (nothing to land on below it), roped by its first letter. */
const roped = (rope: MatterAssembly["rope"] | "none" = { atom: "a", lengthPx: LENGTH, strength: 1e6 }) => {
  const lv = level({ width: 1000, height: 1000, platforms: [{ x0: 290, x1: 370, y: LINE, blockId: 0, charStart: 0, charEnd: 6, kind: "line" }] });
  const p = createPhysics({ level: lv, physics: PROPS, gravityPx: G, rng: seededRng(1), pieces: PIECES });
  const atoms: NewAtom[] = KEYS.map((key, i) => ({ key, x: 305 + i * 10, y: LINE + 9, w: 10, h: 18, group: "w" }));
  const id = p.addCompound(atoms, undefined, { fracture: { mode: "progressive" }, propKind: "word", ...(rope !== "none" ? { rope } : {}) })!;
  return { p, id };
};
const fromRight = (speed: number): StrikeRecord => ({ from: { x: 375, y: LINE + 9 }, to: { x: 354, y: LINE + 9 }, v: { x: -speed, y: 0 }, mass: 1 });
const atomA = (p: ReturnType<typeof roped>["p"], id: number) => p.atoms(id).find((a) => a.key === "a")!;
const fromHome = (q: { x: number; y: number }) => Math.hypot(q.x - HOME_A.x, q.y - HOME_A.y);

describe("B2: rope, as authored data", () => {
  it("knocked loose, the word hangs from its letter's home on the rope: never past its length, and taut at rest", () => {
    const { p, id } = roped();
    p.strike(fromRight(700), open);
    expect(p.compounds().loose).toContain(id);
    expect(p.hinge(id)).toMatchObject({ atom: "a", rope: LENGTH, x: HOME_A.x, y: HOME_A.y });
    let far = 0;
    for (let i = 0; i < 360; i++) { p.step(open); far = Math.max(far, fromHome(atomA(p, id))); }
    expect(far).toBeLessThan(LENGTH + 1.5);
    expect(fromHome(atomA(p, id))).toBeGreaterThan(LENGTH - 1.5);
    expect(atomA(p, id).y).toBeGreaterThan(HOME_A.y + LENGTH * 0.8);
  });

  it("slack inside its length: the word falls freely until the rope goes taut", () => {
    const { p, id } = roped();
    p.strike(fromRight(700), open);
    const y0 = p.prop(id).y;
    for (let i = 0; i < 4; i++) p.step(open);
    expect(fromHome(atomA(p, id))).toBeLessThan(LENGTH - 2);
    expect(p.prop(id).y).toBeGreaterThan(y0);
  });

  it("over its strength the rope lets go: the cut between its letter and the page, and the word falls", () => {
    const { p, id } = roped({ atom: "a", lengthPx: LENGTH, strength: 0.001 });
    p.strike(fromRight(700), open);
    p.takeEvents();
    let cut = false;
    for (let i = 0; i < 60 && !cut; i++) { p.step(open); cut = p.takeEvents().some((e) => e.kind === "cut" && e.a === "a" && e.b === PAGE); }
    expect(cut).toBe(true);
    expect(p.hinge(id)).toBeNull();
    for (let i = 0; i < 60; i++) p.step(open);
    expect(fromHome(atomA(p, id))).toBeGreaterThan(LENGTH + 20);
  });

  it("put down within its length it stays on the rope; put further away, off it with the cut", () => {
    const { p, id } = roped();
    p.strike(fromRight(700), open);
    for (let i = 0; i < 120; i++) p.step(open);
    p.takeEvents();
    p.placeProp(id, HOME_A.x + 25, HOME_A.y + 20);
    expect(p.hinge(id)).not.toBeNull();
    p.placeProp(id, HOME_A.x + 200, HOME_A.y + 20);
    expect(p.hinge(id)).toBeNull();
    expect(p.takeEvents()).toContainEqual({ kind: "cut", a: "a", b: PAGE });
  });

  it("without the authored rope the word just falls; a rope with a bad length or strength is refused", () => {
    const { p, id } = roped("none");
    p.strike(fromRight(700), open);
    expect(p.hinge(id)).toBeNull();
    const base: MatterAssembly = { fracture: { mode: "progressive" }, propKind: "word" };
    expect(validMatterAssembly({ ...base, rope: { atom: "a", lengthPx: 40, strength: 10 } })).toBe(true);
    for (const rope of [{ atom: "a", lengthPx: -1, strength: 10 }, { atom: "a", lengthPx: 40, strength: 0 }, { atom: "a", lengthPx: Number.NaN, strength: 10 }])
      expect(validMatterAssembly({ ...base, rope })).toBe(false);
  });
});
