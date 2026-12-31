import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics, GLOVE_MARKER, installGlove, PX_PER_M } from "../src/index.js";

// The lab's glove (G2, architect's rulings 2026-12-27): a capped mouse joint, its target a
// command each step; letting go keeps the body's own velocity; only builds that pass it in have it.
const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 },
  friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 30, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const PIECES: PiecePhysics = { maxPieces: 60, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450,
  minAreaPx2: 720, neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7,
  strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6 };
const G = 2200;
const level = () => buildLevel({ platforms: [{ x0: 0, x1: 1000, y: 500, blockId: 0, charStart: 0, charEnd: 10, kind: "line" }],
  solids: [], width: 1000, height: 1000, contentEmPx: 16 });
const physics = (glove = true) =>
  createPhysics({ level: level(), physics: PROPS, gravityPx: G, rng: seededRng(5), pieces: PIECES, ...(glove ? { glove: installGlove } : {}) });
/** A force that lifts `kg` against gravity with room to spare (N, the solver's units). */
const lifts = (kg: number) => kg * (G / PX_PER_M) * 1.5;
const rest = (p: ReturnType<typeof physics>, n = 120) => { for (let i = 0; i < n; i++) p.step(); };
/** A word put down on the line (dynamic, as after a throw or a put-down). */
const put = (p: ReturnType<typeof physics>, x: number) => {
  const id = p.addProp({ kind: "word", x, y: 480, w: 40, h: 16 })!;
  p.placeProp(id, x, 480);
  return id;
};

describe("the glove: a capped mouse joint", () => {
  it("is there only when the build passes it in", () => {
    expect(physics(false).glove).toBeNull();
    expect(physics().glove).not.toBeNull();
    expect(GLOVE_MARKER).toBe("ww-lab-glove");
  });

  it("holds a body at a point on it and follows the target, one command per step", () => {
    const p = physics();
    const id = put(p, 300);
    rest(p);
    const s0 = p.prop(id);
    expect(p.glove!.hold(id, s0.x, s0.y, lifts(10))).toBe(true);
    expect(p.glove!.held()).toBe(id);
    p.glove!.target(420, 300);
    rest(p, 90);
    const s = p.prop(id);
    expect(Math.hypot(s.x - 420, s.y - 300)).toBeLessThan(6);
    expect(s.mode).not.toBe("carried"); // dynamic: it collides as itself
  });

  it("refuses a point outside the body, what's in Jay's hand, and a second hold while one is held", () => {
    const p = physics();
    const a = put(p, 300);
    const b = put(p, 600);
    rest(p);
    expect(p.glove!.hold(a, 900, 100, lifts(10))).toBe(false);
    const inHand = p.addProp({ kind: "word", x: 800, y: 300, w: 40, h: 16 })!; // carried: kinematic, Jay's
    expect(p.glove!.hold(inHand, 800, 300, lifts(10))).toBe(false);
    const sa = p.prop(a), sb = p.prop(b);
    expect(p.glove!.hold(a, sa.x, sa.y, lifts(10))).toBe(true);
    expect(p.glove!.hold(b, sb.x, sb.y, lifts(10))).toBe(false);
  });

  it("caps its force: what's too heavy for it lags far behind and can't be lifted", () => {
    const p = physics();
    const light = put(p, 300);
    rest(p);
    const kg = p.mass(light);
    const s = p.prop(light);
    p.glove!.hold(light, s.x, s.y, kg * (G / PX_PER_M) * 0.5); // half its weight
    p.glove!.target(s.x, s.y - 200);
    rest(p, 120);
    expect(p.prop(light).y).toBeGreaterThan(s.y - 10); // still on the line
  });

  it("doesn't move what it holds without a step (stopped time follows only on steps)", () => {
    const p = physics();
    const id = put(p, 300);
    rest(p);
    const s = p.prop(id);
    p.glove!.hold(id, s.x, s.y, lifts(10));
    p.glove!.target(600, 200);
    p.glove!.target(700, 100);
    expect(p.prop(id)).toEqual(p.prop(id));
    expect(p.prop(id).x).toBe(s.x);
    p.step();
    expect(p.prop(id).x).toBeGreaterThan(s.x);
  });

  it("lets go with the body's own velocity, never one from the mouse", () => {
    const p = physics();
    const id = put(p, 300);
    rest(p);
    const s = p.prop(id);
    p.glove!.hold(id, s.x, s.y, lifts(10));
    p.glove!.target(800, 200);
    for (let i = 0; i < 6; i++) p.step();
    const before = p.prop(id);
    const v = p.glove!.release();
    expect(v).toEqual({ vx: before.vx, vy: before.vy });
    expect(p.glove!.held()).toBeNull();
    const after = p.prop(id);
    expect([after.vx, after.vy]).toEqual([before.vx, before.vy]);
    p.step();
    expect(p.prop(id).vx).toBeCloseTo(before.vx, 0); // free: gravity only
    expect(p.glove!.release()).toBeNull();
  });

  it("lets go by itself when what it holds is gone", () => {
    const p = physics();
    const id = put(p, 300);
    rest(p);
    const s = p.prop(id);
    p.glove!.hold(id, s.x, s.y, lifts(10));
    p.removeProp(id);
    p.step();
    expect(p.glove!.held()).toBeNull();
    expect(p.bodyCount()).toBeGreaterThan(0);
  });

  it("steps exactly as before when no build passes it in, or nothing is held", () => {
    const run = (glove: boolean) => {
      const p = physics(glove);
      const ids = [0, 1, 2].map((i) => p.addProp({ kind: "word", x: 100 + i * 200, y: 100, w: 40, h: 16 })!);
      ids.forEach((id, i) => p.throwProp(id, 200 - i * 100, -100));
      const out: string[] = [];
      for (let i = 0; i < 150; i++) { p.step(); out.push(JSON.stringify(p.props())); }
      return out;
    };
    expect(run(true)).toEqual(run(false));
  });
});
