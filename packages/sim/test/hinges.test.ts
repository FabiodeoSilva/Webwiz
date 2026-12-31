// P2 B2, the architect's ruling on peeling: a word's attachment is the sum of its letters'
// edges. A blow that beats it peels them from the blow's end; with a hinge material the last,
// the farthest from the blow, becomes a revolute joint to the page at that letter's outer edge,
// holding that edge's share. The hinge breaking drops the word whole and reports the cut.
import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { PAGE, createPhysics, type FractureGate, type NewAtom, type StrikeRecord } from "../src/index.js";
import { level } from "./support/movement.js";

const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const BASE: PiecePhysics = { maxPieces: 200, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720,
  neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6, maxSpinRadS: 8 };
const HINGED: PiecePhysics = { ...BASE, weldBreaksTo: "hinge" };
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const G = 2400, LINE = 400, KEYS = ["a", "b", "c", "d", "e", "f"];
const LETTER = { w: 10, h: 18, mass: 10 * 18 * 0.8 / (32 * 32) };

/** A six-letter word from x 300 to 360, its letters held by their word (B1). */
const word = (pieces = HINGED) => {
  const lv = level({ width: 1000, height: 1000, platforms: [{ x0: 100, x1: 900, y: LINE, blockId: 0, charStart: 0, charEnd: 6, kind: "line" }] });
  const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: G, rng: seededRng(1), pieces });
  const atoms: NewAtom[] = KEYS.map((key, i) => ({ key, x: 305 + i * 10, y: LINE + 9, w: 10, h: 18, group: "w" }));
  physics.addCompound(atoms);
  return physics;
};
type P = ReturnType<typeof word>;
/** Sideways along the line into its end letter: from the right into f, or from the left into a. */
const fromRight = (speed: number, mass: number): StrikeRecord => ({ from: { x: 375, y: LINE + 9 }, to: { x: 354, y: LINE + 9 }, v: { x: -speed, y: 0 }, mass });
const fromLeft = (speed: number, mass: number): StrikeRecord => ({ from: { x: 285, y: LINE + 9 }, to: { x: 306, y: LINE + 9 }, v: { x: speed, y: 0 }, mass });
const hung = (p: P) => p.compounds().loose.flatMap((id) => { const h = p.hinge(id); return h ? [{ id, ...h }] : []; });

describe("B2: peeling, and the hinge it leaves", () => {
  it("a blow that beats the word hangs it by the letter farthest from the blow, at that letter's outer edge; mirrored, the other end", () => {
    const right = word();
    right.strike(fromRight(700, 1), open);
    expect(hung(right).map(({ x, y, atom }) => ({ x, y, atom }))).toEqual([{ x: 300, y: LINE + 9, atom: "a" }]);
    const left = word();
    left.strike(fromLeft(700, 1), open);
    expect(hung(left).map(({ x, y, atom }) => ({ x, y, atom }))).toEqual([{ x: 360, y: LINE + 9, atom: "f" }]);
  });

  it("its strength is that edge's share of the word's attachment, not a letter bond", () => {
    const p = word();
    p.strike(fromRight(700, 1), open);
    // The word's attachment is its floor (720 px² of word density) × attachSpeed; a by-mass share of six equal letters is a sixth.
    const word0 = Math.max(6 * LETTER.mass, 720 * 0.8 / 1024) * 900;
    expect(hung(p)[0]!.strength).toBeCloseTo(word0 / 6, 6);
  });

  it("without the material rule nothing hangs: the word comes off whole", () => {
    const p = word(BASE);
    p.strike(fromRight(700, 1), open);
    expect(p.compounds().loose).toHaveLength(1);
    expect(hung(p)).toEqual([]);
  });

  it("hanging, it holds the word's weight and swings below its pivot", () => {
    const p = word();
    p.strike(fromRight(700, 1), open);
    const [h] = hung(p);
    for (let i = 0; i < 240; i++) p.step(open);
    expect(p.hinge(h!.id)).not.toBeNull();
    const at = p.prop(h!.id);
    expect(Math.hypot(at.x - h!.x, at.y - h!.y)).toBeCloseTo(30, 0); // the centre, half the word from the pivot
    expect(p.takeEvents().filter((e) => e.kind === "cut")).toEqual([]);
  });

  it("swings with the period of its own body about the pivot, 2π√(I / m·g·d), within 10%, below 15°", () => {
    const p = word();
    p.strike(fromRight(700, 1), open);
    const [h] = hung(p);
    // Hang it 10° off straight down, still: pivot to centre is half the word.
    const d = 30, phi = 10 * Math.PI / 180;
    p.placeProp(h!.id, h!.x - d * Math.sin(phi), h!.y + d * Math.cos(phi), Math.PI / 2 + phi);
    // I about the pivot, from the body's own letters: each a 10 × 18 box at 5, 15, … 55 px from it.
    const I = KEYS.reduce((s, _, i) => s + LETTER.mass * ((LETTER.w ** 2 + LETTER.h ** 2) / 12 + (5 + 10 * i) ** 2), 0);
    const expected = 2 * Math.PI * Math.sqrt(I / (6 * LETTER.mass * G * d));
    const swing = (): number => { const at = p.prop(h!.id); return Math.atan2(h!.y - at.y, at.x - h!.x) + Math.PI / 2; };
    const crossings: number[] = [];
    let prev = swing(), largest = 0;
    for (let i = 1; i <= 600; i++) {
      p.step(open);
      const now = swing();
      largest = Math.max(largest, Math.abs(now));
      if (Math.sign(now) !== Math.sign(prev) && prev !== 0) crossings.push(i - Math.abs(now) / Math.abs(now - prev));
      prev = now;
    }
    expect(p.hinge(h!.id)).not.toBeNull();
    expect(largest * 180 / Math.PI).toBeLessThan(15);
    expect(crossings.length).toBeGreaterThan(4);
    const period = 2 * (crossings.at(-1)! - crossings[0]!) / (crossings.length - 1) / 60;
    expect(Math.abs(period - expected) / expected).toBeLessThan(0.1);
  });

  it("over its share the hinge lets go: the cut between its letter and the page, and the word falls", () => {
    const p = word();
    p.strike(fromRight(1400, 1), open);
    const [h] = hung(p);
    expect(h).toBeDefined();
    p.takeEvents();
    p.step(open);
    expect(p.hinge(h!.id)).toBeNull();
    expect(p.takeEvents()).toContainEqual({ kind: "cut", a: h!.atom, b: PAGE });
    const y0 = p.prop(h!.id).y;
    for (let i = 0; i < 20; i++) p.step(open);
    expect(p.prop(h!.id).y).toBeGreaterThan(y0 + 5);
  });

  it("put somewhere, a hanging word comes off its hinge, with the cut, and stays where it was put", () => {
    const p = word();
    p.strike(fromRight(700, 1), open);
    const [h] = hung(p);
    p.takeEvents();
    p.placeProp(h!.id, 600, 300);
    expect(p.hinge(h!.id)).toBeNull();
    expect(p.takeEvents()).toContainEqual({ kind: "cut", a: "a", b: PAGE });
    p.step(open);
    expect(Math.hypot(p.prop(h!.id).x - 600, p.prop(h!.id).y - 300)).toBeLessThan(2);
  });

  it("taken in his hand, a hanging word comes off its hinge, with the cut", () => {
    const p = word();
    p.strike(fromRight(700, 1), open);
    const [h] = hung(p);
    p.takeEvents();
    p.carry(h!.id, 330, 300);
    p.step(open);
    expect(p.hinge(h!.id)).toBeNull();
    expect(p.takeEvents()).toContainEqual({ kind: "cut", a: "a", b: PAGE });
  });

  it("healed or removed, the hinge goes with its word: no anchor left, no cut", () => {
    const p = word();
    p.strike(fromRight(700, 1), open);
    const [h] = hung(p);
    p.takeEvents();
    p.removeProp(h!.id);
    p.step(open);
    expect(hung(p)).toEqual([]);
    expect(p.takeEvents().filter((e) => e.kind === "cut")).toEqual([]);
  });
});

describe("B2: friction at the hinge", () => {
  it("with the hinge's friction, a swinging word comes to rest hanging, near straight down, still on its hinge", () => {
    const p = word({ ...HINGED, hingeFriction: 0.03 });
    p.strike(fromRight(700, 1), open);
    const [h] = hung(p);
    // Let go 60° off straight down.
    const d = 30, phi = 60 * Math.PI / 180;
    p.placeProp(h!.id, h!.x - d * Math.sin(phi), h!.y + d * Math.cos(phi), Math.PI / 2 + phi);
    let steps = 0;
    for (; steps < 600 && p.prop(h!.id).mode !== "resting"; steps++) p.step(open);
    expect(steps).toBeLessThan(600); // asleep within ten seconds
    expect(p.hinge(h!.id)).not.toBeNull();
    const at = p.prop(h!.id);
    // At rest within the friction's dead band, asin(0.03) ≈ 1.7°, of straight down.
    expect(Math.abs(Math.atan2(at.x - h!.x, at.y - h!.y)) * 180 / Math.PI).toBeLessThan(3);
  });

  it("without it the swing keeps going: the pendulum's own period is measured frictionless", () => {
    const p = word();
    p.strike(fromRight(700, 1), open);
    const [h] = hung(p);
    const d = 30, phi = 60 * Math.PI / 180;
    p.placeProp(h!.id, h!.x - d * Math.sin(phi), h!.y + d * Math.cos(phi), Math.PI / 2 + phi);
    for (let i = 0; i < 600; i++) p.step(open);
    expect(p.prop(h!.id).mode).toBe("flying");
  });
});

describe("B2: a hanging word sheds a letter (L3)", () => {
  it("the hinge goes with the part that holds its letter, at the same pivot; the shed part falls free", () => {
    // Weak letter bonds, so a thrown crate can break one while the word hangs.
    const p = word({ ...HINGED, cohesionSpeed: 15 });
    p.strike(fromRight(700, 1), open);
    const [h] = hung(p);
    // Hang it straight down, still: turned about its pivot, its centre as far below it as it is now.
    const now = p.prop(h!.id), d = Math.hypot(now.x - h!.x, now.y - h!.y);
    p.placeProp(h!.id, h!.x, h!.y + d, Math.PI / 2);
    expect(p.hinge(h!.id)).not.toBeNull();
    for (let i = 0; i < 30; i++) p.step(open);
    p.takeEvents();
    // A crate thrown sideways into its bottom letter bends it about the hinge.
    const crate = p.addProp({ kind: "crate", x: h!.x - 40, y: h!.y + 55, w: 20, h: 20 })!;
    p.placeProp(crate, h!.x - 40, h!.y + 55);
    p.throwProp(crate, 1400, 0);
    let split = false;
    for (let i = 0; i < 120 && !split; i++) {
      p.step(open);
      split = p.takeEvents().some((e) => e.kind === "split");
    }
    expect(split).toBe(true);
    const holder = p.compounds().loose.find((id) => p.atoms(id).some((a) => a.key === "a"))!;
    expect(p.hinge(holder)).toEqual({ x: h!.x, y: h!.y, atom: "a", strength: h!.strength, angle0: h!.angle0 });
    expect(hung(p).map((x) => x.id)).toEqual([holder]);
    // The pivot holds where it was: the part's letter a stays at it.
    for (let i = 0; i < 60; i++) p.step(open);
    const a = p.matterAt("a")!;
    expect(Math.hypot(a.x - h!.x, a.y - (h!.y + 5))).toBeLessThan(3);
  });
});

describe("the frame profile's census", () => {
  it("counts bodies awake and asleep, contacts and joints", () => {
    const p = word();
    const before = p.census();
    expect(before.joints).toBe(0);
    p.strike(fromRight(700, 1), open);
    p.step(open);
    const after = p.census();
    expect(after.joints).toBe(1); // the hinge
    expect(after.awake).toBeGreaterThanOrEqual(1); // the hanging word, swinging
    expect(after.contacts).toBeGreaterThanOrEqual(after.touching);
  });
});

describe("B2: the hinge's stops (owner, 2026-12-29: a hinge swung 367°)", () => {
  const LIMIT = (170 * Math.PI) / 180;
  /** Turned about its pivot to `angle`: the word's centre half its length from the pivot, along it. */
  const turn = (p: P, h: ReturnType<typeof hung>[number], angle: number) =>
    p.placeProp(h.id, h.x + 30 * Math.cos(angle), h.y + 30 * Math.sin(angle), angle);
  /** Let go past the stop above the line, where its own weight would take it round the pivot: the widest it turns, from where it first hung. */
  const widest = (pieces: PiecePhysics) => {
    const p = word(pieces);
    p.strike(fromRight(700, 1), open);
    const [h] = hung(p);
    turn(p, h!, -(LIMIT - 0.05));
    let most = 0;
    for (let i = 0; i < 240; i++) {
      p.step(open);
      expect(p.hinge(h!.id)).not.toBeNull();
      most = Math.max(most, Math.abs(p.prop(h!.id).angle - h!.angle0));
    }
    return { p, h: h!, most };
  };

  it("the hinge carries its limit and the angle it is measured from", () => {
    const p = word({ ...HINGED, hingeLimit: LIMIT });
    p.strike(fromRight(700, 1), open);
    const [h] = hung(p);
    expect(h).toMatchObject({ angle0: 0, limit: LIMIT });
  });

  it("with its stops, it never turns past them, however it swings", () => {
    expect(widest({ ...HINGED, hingeLimit: LIMIT }).most).toBeLessThan(LIMIT + 0.05);
  });

  // A stop works the same at any angle. This word can't swing past about 155° (it meets the page),
  // so the fast swing runs into the 135° stop the lab first caught overshooting.
  const FAST = (3 * Math.PI) / 4;
  it("a fast swing into a stop stops at it, not a step past it (at 135° the lab read 142°)", () => {
    const p = word({ ...HINGED, maxSpinRadS: 8, hingeLimit: FAST });
    p.strike(fromRight(700, 1), open);
    const [h] = hung(p);
    turn(p, h!, 0); // held out level, let go: it swings down through straight down and on into the far stop
    let most = 0;
    for (let i = 0; i < 240; i++) { p.step(open); if (!p.hinge(h!.id)) break; most = Math.max(most, Math.abs(p.prop(h!.id).angle - h!.angle0)); }
    expect(most).toBeGreaterThan(FAST - 0.1); // it reached the stop
    expect(most).toBeLessThan(FAST + 0.02); // and didn't pass it
  });

  it("planted: without them the same swing goes past the stop (what the lab caught)", () => {
    expect(widest(HINGED).most).toBeGreaterThan(LIMIT + 0.3);
  });

  it("a repin after a split keeps the stops where the word first hung", () => {
    const p = word({ ...HINGED, cohesionSpeed: 15, hingeLimit: LIMIT });
    p.strike(fromRight(700, 1), open);
    const [h] = hung(p);
    // Hung straight down and still, as in the split above (its centre as far from the pivot as now).
    const now = p.prop(h!.id), d = Math.hypot(now.x - h!.x, now.y - h!.y);
    p.placeProp(h!.id, h!.x, h!.y + d, Math.PI / 2);
    expect(p.hinge(h!.id)).not.toBeNull();
    for (let i = 0; i < 30; i++) p.step(open);
    p.takeEvents();
    const crate = p.addProp({ kind: "crate", x: h!.x - 40, y: h!.y + 55, w: 20, h: 20 })!;
    p.placeProp(crate, h!.x - 40, h!.y + 55);
    p.throwProp(crate, 1400, 0);
    let split = false;
    for (let i = 0; i < 120 && !split; i++) { p.step(open); split = p.takeEvents().some((e) => e.kind === "split"); }
    expect(split).toBe(true);
    const holder = p.compounds().loose.find((id) => p.atoms(id).some((a) => a.key === "a"))!;
    expect(p.hinge(holder)).toMatchObject({ angle0: h!.angle0, limit: LIMIT });
  });

  it("the shipped letters have stops", async () => {
    const { LETTER_PIECE_PHYSICS } = await import("@webwiz/content");
    expect(LETTER_PIECE_PHYSICS.hingeLimit).toBeCloseTo(LIMIT, 9);
  });
});
