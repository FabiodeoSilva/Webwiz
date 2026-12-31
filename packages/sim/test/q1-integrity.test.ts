// Group Q1 (physics audit of 2026-12-30, the architect's triage rulings 1 to 3): each finding's
// probe as a named regression. Rulings: docs/reviews/physics-audit-2026-12-30-triage.md.
import { describe, expect, it } from "vitest";
import { seededRng } from "@webwiz/protocol";
import type { JayMatter, PiecePhysics, PropPhysics } from "@webwiz/content";
import { createPhysics, DEFAULT_DORMANCY } from "../src/index.js";
import { TUNING as T, level } from "./support/movement.js";

// The tests' own tuning, as in dormancy.test.ts, so they don't move when content is retuned.
const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 0, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const PIECES: PiecePhysics = { maxPieces: 400, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720,
  neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6, maxSpinRadS: 8 };
const JAY: JayMatter = { jayMassKg: 70, pushMassKg: 32, strainFactor: 3, supportSpeed: 30, hitImpulse: 200, pushGraceSteps: 6, carryRunFloor: 0.6, carryJumpFloor: 0.75 };

const open = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const mk = (seed = 1, lv = level({ width: 1200, height: 1000 }), physics = {}) =>
  createPhysics({ level: lv, physics: { ...PROPS, throwSpin: 0, ...physics }, gravityPx: T.gravity, rng: seededRng(seed), pieces: PIECES, jay: JAY, maxSlopeDeg: T.maxSlopeDeg });
/** One line at y=400 with a 100 px hole at x 450 to 550. */
const holed = (em?: number) => {
  const lv = level({ width: 1200, height: 1000, ...(em ? { contentEmPx: em } : {}), platforms: [{ x0: 100, x1: 900, y: 400, blockId: 0, charStart: 0, charEnd: 10, kind: "line" }] });
  lv.addHole(1, [{ x: 450, y: 395, w: 100, h: 20 }]);
  return lv;
};

describe("ruling 1: dormancy keeps identity", () => {
  it("D3/PL9 Back island rehydrates its pocket and filters before solving (F1, seed 7)", () => {
    const p = mk(7, holed());
    const id = p.addCompound([{ key: "a", x: 500, y: 200, w: 10, h: 10 }])!;
    p.strike({ from: { x: 480, y: 200 }, to: { x: 500, y: 200 }, v: { x: 1000, y: 0 }, mass: 10 }, open);
    p.placeProp(id, 500, 360);
    for (let i = 0; i < 180; i++) p.step(open);
    const asleep = p.prop(id);
    expect(asleep.plane).toBe("back");
    p.setDormancy(DEFAULT_DORMANCY);
    for (let i = 0; i < 100; i++) p.step(open);
    const rested = p.prop(id);
    expect(rested.dormant).toBe(true);
    // Dormant, it keeps its pocket: the pocket is part of its record.
    expect(p.pockets().length).toBe(1);
    p.wakeIn({ x: 480, y: 380, w: 40, h: 100 });
    let first = Infinity, fastest = 0;
    for (let i = 0; i < 10; i++) {
      p.step(open);
      const q = p.prop(id);
      expect(p.planeViolations()).toEqual([]);
      expect(q.plane).toBe("back");
      if (i === 0) first = Math.hypot(q.x - rested.x, q.y - rested.y);
      fastest = Math.max(fastest, Math.hypot(q.vx, q.vy));
    }
    expect(first).toBeLessThan(0.5);
    expect(fastest).toBeLessThan(0.32);
    expect(Math.abs(p.prop(id).y - rested.y)).toBeLessThan(0.5); // still on its pocket floor
  });

  it("I1 dormant atom owns its interval until restored (F3, seed 7)", () => {
    const p = mk(7);
    const a = { key: "a", x: 500, y: 200, w: 10, h: 10, sourceSpan: { block: "b", start: 0, end: 1 } };
    const id = p.addCompound([a])!;
    p.strike({ from: { x: 480, y: 200 }, to: { x: 500, y: 200 }, v: { x: 1000, y: 0 }, mass: 10 }, open);
    p.placeProp(id, 500, 900);
    p.setDormancy(DEFAULT_DORMANCY);
    for (let i = 0; i < 360; i++) p.step(open);
    expect(p.prop(id).dormant).toBe(true);
    const bodies = p.propCount();
    // The same key, another key on the same span, a one-character overlap: all refused.
    expect(p.addCompound([{ ...a }])).toBeNull();
    expect(p.addCompound([{ ...a, key: "b" }])).toBeNull();
    expect(p.addCompound([{ ...a, key: "c", sourceSpan: { block: "b", start: 0, end: 2 } }])).toBeNull();
    expect(p.propCount()).toBe(bodies);
    // A span it doesn't hold is free.
    expect(p.addCompound([{ ...a, key: "d", sourceSpan: { block: "b", start: 1, end: 2 } }])).not.toBeNull();
  });

  it("I7 waking island at full body cap is atomic (F4, seed 1)", () => {
    const p = mk(1, level({ width: 1200, height: 1000 }), { maxDynamicProps: 2 });
    const id = p.addCompound([{ key: "a", x: 200, y: 200, w: 10, h: 10 }])!;
    p.strike({ from: { x: 180, y: 200 }, to: { x: 200, y: 200 }, v: { x: 1000, y: 0 }, mass: 10 }, open);
    p.placeProp(id, 200, 900);
    p.setDormancy(DEFAULT_DORMANCY);
    for (let i = 0; i < 360; i++) p.step(open);
    expect(p.prop(id).dormant).toBe(true);
    expect(p.addProp({ kind: "word", x: 700, y: 300, w: 20, h: 10 })).not.toBeNull();
    expect(p.addProp({ kind: "word", x: 800, y: 300, w: 20, h: 10 })).not.toBeNull();
    p.wakeIn({ x: 180, y: 950, w: 50, h: 50 });
    for (let i = 0; i < 5; i++) {
      p.step(open);
      expect(p.propCount()).toBeLessThanOrEqual(2);
    }
    // It stays dormant, whole, and is counted as held back.
    expect(p.prop(id).dormant).toBe(true);
    expect(p.dormantAtoms()).toBe(1);
    expect(p.wakeDeferred()).toBe(1);
  });
});

describe("ruling 2: crossing into Back is resolved at the moment of crossing", () => {
  it("PL6 one-line pocket catches a capped fall on its entry tick (F2, seeds 1 to 32)", () => {
    const bad: unknown[] = [];
    for (let seed = 1; seed <= 32; seed++) {
      const rng = seededRng(seed), w = 4 + rng() * 8;
      const p = mk(seed, holed(10));
      const id = p.addProp({ kind: "word", x: 500, y: 399 - rng() * 3, w, h: w })!;
      p.throwProp(id, 0, 1400);
      let deepest = 0;
      for (let i = 0; i < 20; i++) {
        p.step(open);
        const q = p.prop(id);
        deepest = Math.max(deepest, q.y + q.h / 2);
      }
      const q = p.prop(id);
      // The pocket's floor is 1.5 em under the line: y 415. Only the contact skin may pass it.
      if (q.plane !== "back" || deepest > 415 + 1) bad.push({ seed, w, deepest, plane: q.plane });
    }
    expect(bad).toEqual([]);
  });
});

describe("ruling 3: a release waits until there's room", () => {
  const walled = () => level({ width: 1200, height: 1000, solids: [{ x: 500, y: 200, w: 100, h: 300, blockId: 0 }] });
  it("PL2 release into Play wall waits in Near, and is let go at the nearest clear spot (F6)", () => {
    const p = mk(1, walled());
    // Half inside the wall's right side: the nearest clear spot is 15 px along the throw.
    const id = p.addProp({ kind: "word", x: 595, y: 300, w: 20, h: 20 })!;
    p.step(open);
    expect(p.throwProp(id, 300, 0)).toBe(true);
    const q = p.prop(id);
    expect(q.plane).toBe("play");
    expect(q.x - q.w / 2).toBeGreaterThanOrEqual(600 - 0.01);
    expect(q.x - q.w / 2).toBeLessThan(602); // the nearest spot, not somewhere past it
    expect(q.y).toBeCloseTo(300, 3);
  });
  // Amended (architect, 2026-12-31, #310): the search follows the item's natural path, never into
  // what blocks it. A drop: in front of him, behind, down, up last; sideways max(one prop size,
  // past his torso + 8 px); fixed order, mirrored by facing.
  // A 20 px picture exactly over the item, overlapping its top by 5 px: up is deeper in.
  const underPicture = (extra: { x: number; y: number; w: number; h: number; blockId: number }[] = []) =>
    level({ width: 1200, height: 1000, solids: [{ x: 540, y: 150, w: 20, h: 145, blockId: 0 }, ...extra] });
  it("PL2 a drop under a picture lands in front of him", () => {
    const p = mk(1, underPicture());
    const id = p.addProp({ kind: "word", x: 550, y: 300, w: 20, h: 20 })!;
    p.step(open);
    expect(p.throwProp(id, 0, 0, 1)).toBe(true);
    const q = p.prop(id);
    expect(q.plane).toBe("play");
    expect(q.x).toBeGreaterThan(550 + 17); // in front: out from under it, to his right
    expect(q.x).toBeLessThan(550 + 21); // and the nearest such spot
    expect(q.y).toBeCloseTo(300, 3); // not down, not up
  });
  it("PL2 facing left mirrors it", () => {
    const right = mk(1, underPicture()), left = mk(1, underPicture());
    const a = right.addProp({ kind: "word", x: 550, y: 300, w: 20, h: 20 })!, b = left.addProp({ kind: "word", x: 550, y: 300, w: 20, h: 20 })!;
    right.step(open); left.step(open);
    expect(right.throwProp(a, 0, 0, 1)).toBe(true);
    expect(left.throwProp(b, 0, 0, -1)).toBe(true);
    expect(550 - left.prop(b).x).toBeCloseTo(right.prop(a).x - 550, 6);
    expect(left.prop(b).y).toBeCloseTo(right.prop(a).y, 6);
  });
  it("PL2 walled in on both sides and under a picture, with a floor below: refused, still in hand", () => {
    const p = mk(1, underPicture([{ x: 500, y: 150, w: 39, h: 300, blockId: 1 }, { x: 561, y: 150, w: 39, h: 300, blockId: 2 }, { x: 500, y: 312, w: 100, h: 60, blockId: 3 }]));
    const id = p.addProp({ kind: "word", x: 550, y: 300, w: 20, h: 20 })!;
    p.step(open);
    for (const facing of [1, -1] as const) expect(p.mayRelease(id, 0, 0, facing)).toBe(false);
    expect(p.throwProp(id, 0, 0, 1)).toBe(false);
    expect(p.prop(id).mode).toBe("carried");
    expect(p.prop(id).plane).not.toBe("play");
  });
  it("PL2 sideways the search reaches past his torso plus 8 px, when that is more than one prop size", () => {
    // Held over his head, under a picture as wide as he is: one prop size (20 px) isn't enough to
    // get out from under it; past his torso's edge plus 8 px is.
    const p = mk(1, level({ width: 1200, height: 1000, solids: [{ x: 570, y: 150, w: 63, h: 145, blockId: 0 }] }));
    p.setJay({ x: 600, y: 360, w: 54, h: 80, vx: 0, vy: 0 });
    const id = p.addProp({ kind: "word", x: 600, y: 300, w: 20, h: 20 })!;
    p.step(open);
    expect(p.throwProp(id, 0, 0, 1)).toBe(true);
    expect(p.prop(id).x - 10).toBeGreaterThanOrEqual(632);
    expect(p.prop(id).y).toBeCloseTo(300, 3);
  });
  it("PL2 a release with no clear spot is refused: it stays in hand", () => {
    const p = mk(1, walled());
    const id = p.addProp({ kind: "word", x: 550, y: 350, w: 20, h: 20 })!;
    p.step(open);
    expect(p.mayRelease(id, 0, 0)).toBe(false);
    expect(p.throwProp(id, 0, 0)).toBe(false);
    expect(p.prop(id).mode).toBe("carried");
    expect(p.prop(id).plane).not.toBe("play");
  });
});
