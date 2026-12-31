// #271 (the pieces.spec.ts:144 flake), on the Architect's conditions: a loose letter that rests
// stops being a bullet, so it can fall asleep; and one a strike makes fast is a bullet again before
// the solve that moves it, so it never passes through a thin wall or a thin body.
import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { Body } from "planck";
import { FIXED_DT, createPhysics, type FractureGate, type NewAtom } from "../src/index.js";
import { defaultMatterMaterial } from "../src/matter.js";
import { level } from "./support/movement.js";

const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 0, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const PIECES: PiecePhysics = { maxPieces: 400, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720,
  neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6, maxSpinRadS: 8 };
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const G = 2400, FLOOR = 900, H = 18;
const steps = (ms: number) => Math.ceil(ms / 1000 / FIXED_DT);

/** A floor, and a thin stone wall (2 px) standing on it at x = 1600 when asked. */
const scene = (o: { wall?: boolean } = {}) => {
  const lv = level({ width: 4000, height: 1000, platforms: [{ x0: 0, x1: 4000, y: FLOOR, blockId: 0, charStart: 0, charEnd: 4, kind: "line" }],
    ...(o.wall ? { solids: [{ x: 1600, y: FLOOR - 120, w: 2, h: 120, blockId: 1 }] } : {}) });
  const p = createPhysics({ level: lv, physics: PROPS, gravityPx: G, rng: seededRng(5), pieces: PIECES });
  const material = defaultMatterMaterial(PROPS, PIECES);
  let n = 0;
  /** A loose letter (w × h), freed whole in the air, then put at (x, y) and let go as a bullet (a throw with no speed). */
  const letter = (x: number, y: number, w = 14, h = H): number => {
    const k = n++, x0 = 100 + k * 60, y0 = 200;
    const atoms: NewAtom[] = [{ key: `l${String(k).padStart(3, "0")}`, x: x0 + w / 2, y: y0, w, h, material, group: `l${k}` }];
    const id = p.addCompound(atoms)!;
    p.strike({ from: { x: x0 + w + 22, y: y0 }, to: { x: x0 + w - 1, y: y0 }, v: { x: -700, y: 0 }, mass: 1 }, open);
    expect(p.compounds().loose, `letter ${k} freed whole`).toContain(id);
    p.placeProp(id, x, y);
    p.throwProp(id, 0, 0);
    return id;
  };
  const run = (k: number, each?: () => void) => { for (let i = 0; i < k; i++) { p.step(open); each?.(); } };
  return { p, letter, run };
};

describe("#271: a loose letter at rest is no bullet, so it sleeps", () => {
  /** A letter on the floor under five words (48 px wide, staggered), every one let go as a bullet. */
  const stack = () => {
    const s = scene();
    const ids = Array.from({ length: 6 }, (_, k) => k === 0 ? s.letter(2000, FLOOR - H / 2) : s.letter(2000 + (k % 2) * 3, FLOOR - H / 2 - k * H, 48));
    return { s, ids, bottom: ids[0]! };
  };
  /** Planck's setAwake(true) resets an awake body's sleep timer: what a bullet's time-of-impact event does every step it is pressed into another body. */
  const countResets = (run: () => void): number => {
    const setAwake = Body.prototype.setAwake;
    let resets = 0;
    Body.prototype.setAwake = function (this: Body, flag: boolean) { if (flag && this.isDynamic() && this.isAwake()) resets++; return setAwake.call(this, flag); };
    try { run(); } finally { Body.prototype.setAwake = setAwake; }
    return resets;
  };

  it("the letter under the stack falls asleep within 2 s of coming to rest", () => {
    const { s, ids, bottom } = stack();
    let still = -1, asleep = -1;
    for (let i = 0; i < steps(8000) && asleep < 0; i++) {
      s.run(1);
      if (still < 0 && ids.every((id) => Math.hypot(s.p.prop(id).vx, s.p.prop(id).vy) < 2)) still = i;
      if (s.p.prop(bottom).sleeping) asleep = i;
    }
    expect(still, "it came to rest").toBeGreaterThanOrEqual(0);
    expect(asleep, "it fell asleep").toBeGreaterThanOrEqual(0);
    expect((asleep - still) * FIXED_DT).toBeLessThanOrEqual(2);
  });

  it("while the stack settles, sleep timers are reset less than once a step across it (a bullet pressed in: one a step each)", () => {
    const { s } = stack();
    const resets = countResets(() => s.run(steps(5000)));
    expect(resets).toBeLessThan(steps(5000)); // 170 with the fix, 635 keeping the bullet flag
  });
});

describe("#271: a resting letter struck at the throw cap is a bullet before it moves (tunneling)", () => {
  /** A letter resting on the floor, and a thrown one hitting it at the cap toward x+, from 30 px. */
  /** The target is narrow, an "l" (4 px), so a step at its speed is longer than it and the post together. */
  const struck = (s: ReturnType<typeof scene>, x: number, from = 30) => {
    const target = s.letter(x, FLOOR - H / 2, 4);
    s.run(steps(1500));
    expect(s.p.prop(target).sleeping || Math.hypot(s.p.prop(target).vx, s.p.prop(target).vy) < 1).toBe(true);
    const hammer = s.letter(x - from, FLOOR - H / 2);
    s.p.throwProp(hammer, PROPS.throwSpeedMax, 0);
    return target;
  };

  it("toward a thin stone wall: it stops at the wall", () => {
    const s = scene({ wall: true });
    const target = struck(s, 1560);
    let fastest = 0;
    s.run(steps(500), () => { fastest = Math.max(fastest, Math.abs(s.p.prop(target).vx)); });
    expect(fastest, "the strike made it fast").toBeGreaterThan(PROPS.hitSpeedMin * 2);
    expect(s.p.prop(target).x + 2).toBeLessThanOrEqual(1600 + 1);
  });

  /** Whether the "l" gets wholly past the post (its left edge beyond the post's right, at its height) on its first fast steps. */
  const passes = (from: number) => {
    const s = scene();
    const post = s.letter(1600, FLOOR - 30, 2, 60);
    // 10 px short of the post: one fast step (about 17 px) would take it through, unless it is a bullet then.
    const target = struck(s, 1590, from);
    let fast = 0, through = false;
    s.run(steps(200), () => {
      if (fast === 0 && Math.abs(s.p.prop(target).vx) <= PROPS.hitSpeedMin) return;
      if (++fast > 4) return;
      // The post where the "l" meets it: at the l's height, as the post leans (its foot kicked ahead of its centre).
      const t = s.p.prop(target), q = s.p.prop(post), postX = q.x - Math.sin(q.angle) * (t.y - q.y);
      through ||= t.x - 2 > postX + 1;
    });
    expect(fast, "the strike made it fast").toBeGreaterThan(0);
    return through;
  };

  it("toward a thin loose body standing on the floor: thrown from 30 px, it hits the post, not through it", () => {
    expect(passes(30)).toBe(false);
  });

  it("toward a thin loose body: struck by a body already touching it (a strike in the ordinary solve), it hits the post too", () => {
    expect(passes(4 / 2 + 14 / 2 + 0.5)).toBe(false);
  });
});
