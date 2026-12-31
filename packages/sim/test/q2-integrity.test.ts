// Group Q2 (physics audit of 2026-12-30, the architect's triage rulings 4 and 5): each finding's
// probe as a named regression. Rulings: docs/reviews/physics-audit-2026-12-30-triage.md.
import { describe, expect, it } from "vitest";
import { seededRng } from "@webwiz/protocol";
import type { JayMatter, PiecePhysics, PropPhysics } from "@webwiz/content";
import { FIXED_DT, createPhysics, createWorld, jayBodyOf, loadOf, step, type FractureGate } from "../src/index.js";
import { TUNING as T, level } from "./support/movement.js";

// The tests' own tuning, as in dormancy.test.ts, so they don't move when content is retuned.
const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 0, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const PIECES: PiecePhysics = { maxPieces: 400, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720,
  neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6, maxSpinRadS: 8 };
const JAY: JayMatter = { jayMassKg: 70, pushMassKg: 32, strainFactor: 3, supportSpeed: 30, hitImpulse: 200, pushGraceSteps: 6, carryRunFloor: 0.6, carryJumpFloor: 0.75 };
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const mk = (seed: number, lv = level({ width: 1200, height: 1000 }), gravity = T.gravity) =>
  createPhysics({ level: lv, physics: PROPS, gravityPx: gravity, rng: seededRng(seed), pieces: PIECES, jay: JAY, maxSlopeDeg: T.maxSlopeDeg });
/** Ruling 4's bound: Planck's contact skin (its linear slop, 0.005 m at 100 px/m) plus 0.5 px. */
const SKIN_PX = 0.5, BOUND = SKIN_PX + 0.5;

describe("ruling 4: a blocked chain stops Jay's push in the same step", () => {
  /** Four light words in a row against a 20 px stone wall at x=700; Jay walks right into them. */
  const row = (seed: number, dir: 1 | -1, reverseKeys: boolean) => {
    const rng = seededRng(seed), w = 8 + rng() * 12, h = 12 + rng() * 8;
    const wallX = dir > 0 ? 700 : 480; // its near face: 700 pushing right, 500 pushing left
    const face = dir > 0 ? 700 : 500;
    const lv = level({ width: 1200, height: 1000, platforms: [{ x0: 0, x1: 1200, y: 500, blockId: 0, charStart: 0, charEnd: 6, kind: "line" }], solids: [{ x: wallX, y: 0, w: 20, h: 500, blockId: 1 }] });
    const p = mk(seed, lv);
    const slots = [0, 1, 2, 3].map((i) => face - dir * (w / 2 + i * (w + 1) + 0.5));
    const ids = (reverseKeys ? [...slots].reverse() : slots).map((x) => {
      const id = p.addProp({ kind: "word", x, y: 500 - h / 2, w, h })!;
      p.placeProp(id, x, 500 - h / 2);
      return id;
    });
    const world = createWorld(lv, T, { x: face - dir * 180 - (dir > 0 ? T.wizardWidth : 0), y: 500 - T.wizardHeight });
    world.matter = JAY;
    return { p, ids, world, face };
  };
  /** How deep a word's turned box goes into the wall, past its near face (SAT on an axis-aligned wall). */
  const depth = (q: { x: number; y: number; w: number; h: number; angle: number }, face: number, dir: 1 | -1) => {
    const half = (Math.abs(Math.cos(q.angle)) * q.w + Math.abs(Math.sin(q.angle)) * q.h) / 2;
    return dir > 0 ? q.x + half - face : face - (q.x - half);
  };
  for (const [dir, reverseKeys] of [[1, false], [1, true], [-1, false]] as const) {
    it(`T3c four light words against stone, fixture penetration (seed 5; seeds 1 to 32; push ${dir > 0 ? "right" : "left"}${reverseKeys ? ", keys reversed" : ""})`, () => {
      const bad: unknown[] = [];
      for (let seed = 1; seed <= 32; seed++) {
        const { p, ids, world, face } = row(seed, dir, reverseKeys);
        let worst = 0, at = -1, into = 0, stoppedAt: number | null = null, strained = false;
        for (let i = 0; i < 180; i++) {
          p.setJay(jayBodyOf(world.wizard));
          p.bear(loadOf(world, JAY.jayMassKg));
          p.step(open);
          world.surfaces = p.surfaces();
          world.contacts = p.jayContacts();
          if (step(world, i === 0 ? [{ t: "move", x: dir }] : [], FIXED_DT).some((e) => e.t === "strain")) strained = true;
          for (const id of ids) {
            const q = p.prop(id);
            if (q.y >= 500) continue;
            const d = depth(q, face, dir);
            if (d > worst) { worst = d; at = i; }
          }
          // Once the row is blocked he stops and strains: no further than one step's walk from there (ADR-029, decision 3).
          const wz = world.wizard;
          if (stoppedAt === null && world.contacts.some((c) => c.blocked)) stoppedAt = wz.x;
          if (stoppedAt !== null) into = Math.max(into, dir * (wz.x - stoppedAt));
        }
        if (worst > BOUND || stoppedAt === null || !strained || into > T.walkSpeed * FIXED_DT + BOUND) bad.push({ seed, worst: +worst.toFixed(3), at, stopped: stoppedAt !== null, strained, into: +into.toFixed(3) });
      }
      expect(bad).toEqual([]);
    });
  }
});

describe("ruling 5: a refused strike is one solid contact", () => {
  // Gravity off, to isolate the contact: an attached 12×40 word at (500, 300), a 40×40 crate thrown into it.
  const shot = (budget: FractureGate["budget"]) => {
    const p = mk(1, level({ width: 1200, height: 1000 }), 0);
    const a = p.addCompound([{ key: "a", x: 500, y: 300, w: 12, h: 40 }])!;
    const id = p.addProp({ kind: "crate", x: 440, y: 300, w: 40, h: 40 })!;
    p.throwProp(id, 1400, 0);
    const gate: FractureGate = { admissible: { has: () => true }, budget, rectsByAtom: new Map([["a", 1]]) };
    let demand: unknown = null, crossed = false, events = 0;
    const vx: number[] = [];
    for (let i = 0; i < 8; i++) {
      p.step(gate);
      demand = p.takeCapacityDemand() ?? demand;
      events += p.takeEvents().filter((e) => e.kind === "cracked" || e.kind === "cut" || e.kind === "split" || e.kind === "loose").length;
      const q = p.prop(id);
      vx.push(q.vx);
      if (q.x - q.w / 2 > 500 + 6) crossed = true; // its back edge past the word's far side
    }
    return { p, a, id, demand, crossed, events, vx };
  };
  it("L8 denied attached sensor hit retains geometry and resolves closing motion (seed 1)", () => {
    const r = shot({ bodies: 0, atoms: 0, rects: 0 });
    expect(r.demand).not.toBeNull(); // it was scarcity that refused it
    expect(r.p.compounds().attached).toContain(r.a);
    expect(r.p.compounds().loose).toEqual([]);
    expect(r.events).toBe(0);
    expect(r.crossed).toBe(false);
    const q = r.p.prop(r.id);
    expect(q.x + q.w / 2).toBeLessThanOrEqual(500 - 6 + BOUND); // stopped at the word's near side
    // One response, not two: it closes no faster than it came and doesn't bounce back harder than the contact's restitution.
    expect(Math.min(...r.vx)).toBeGreaterThanOrEqual(-1400 * PIECES.strikeRestitution - 1);
    // and once: after it bounces back, nothing turns it round again.
    const back = r.vx.findIndex((v) => v < 0);
    expect(back).toBeGreaterThan(-1);
    expect(r.vx.slice(back).every((v) => v < 0)).toBe(true);
  });
  it("L8 control: the same shot with room breaks the word loose", () => {
    const r = shot({ bodies: Infinity, atoms: Infinity, rects: Infinity });
    expect(r.p.compounds().attached).not.toContain(r.a);
  });
});
