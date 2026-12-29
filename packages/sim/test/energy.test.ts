// P2 exit 2 (owner, 2026-12-29): letters at 30.55 and 23.87 m/s, where the strike law caps a
// launch near (1+e)·kickSpeed. The invariant: no loose piece gains speed beyond what struck it,
// what it met, and what gravity adds over the height it fell; and none leaves the page.
// What broke it: the boot (kinematic: it doesn't give) pushed a letter resting against stone
// through the stone; past the page's edge it fell until Planck's per-step clamp, 3,840 px/s
// (30.55 m/s at the lab's metre). The fix: the boot no longer pushes a body through stone it
// already touches (statics.ts, heldByStone), and a body driven into stone within one step goes
// back to where it started the step (keepOutOfStone).
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { GROUND_KICK, FIXED_DT, createPhysics, createWorld, jayBodyOf, kickRecord, loadOf, step, type Command, type FractureGate, type Level, type NewAtom, type World } from "../src/index.js";
import { level } from "./support/movement.js";

// The shipped numbers (sim imports content for types only, so the test loads them).
const { DEFAULT_JAY_MATTER, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING, LETTER_PIECE_PHYSICS } = await import("@webwiz/content");

const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const G = DEFAULT_TUNING.gravity;
/** Slack per step, px/s: the solver's own give (position correction, friction at a contact). */
const SLACK = 60;
type Physics = ReturnType<typeof createPhysics>;

/**
 * The invariant, checked after every step. A piece's speed may grow only by: a strike this step
 * (at most the strike's cap), the boot ((1+e) times its speed, on top of the piece's own), another
 * piece ((1+e) times the fastest piece's speed last step), and gravity over the height it fell.
 * And it stays on the page.
 */
const watcher = (p: Physics, lv: Level, pieces: PiecePhysics) => {
  const last = new Map<number, { v: number; y: number }>();
  let fastest = 0;
  const broken: string[] = [];
  return {
    broken,
    after: (n: number, struck: boolean) => {
      const boot = p.boot();
      const bootV = boot ? Math.hypot(boot.vx, boot.vy) : 0;
      let now = 0;
      for (const q of p.props()) {
        const id = q.id, v = Math.hypot(q.vx, q.vy);
        const was = last.get(id) ?? { v: 0, y: q.y };
        const fell = Math.sqrt(was.v * was.v + 2 * G * Math.max(0, q.y - was.y));
        const met = Math.max(fell, was.v + (1 + pieces.strikeRestitution) * bootV, (1 + pieces.strikeRestitution) * fastest, struck ? p.speedCapPx : 0);
        if (v > met + SLACK && broken.length < 5) broken.push(`step ${n}: piece ${id} at ${v.toFixed(0)} px/s, at most ${met.toFixed(0)}`);
        if ((q.x < 0 || q.x > lv.width || q.y > lv.height) && broken.length < 5) broken.push(`step ${n}: piece ${id} left the page at (${q.x.toFixed(0)}, ${q.y.toFixed(0)})`);
        last.set(id, { v, y: q.y });
        now = Math.max(now, v);
      }
      fastest = now;
    },
  };
};

/** The 04 kick, as the game runs it: Jay walks along a line of words of mixed sizes into the page's right side, kicking. */
const kickRun = (seed: number, steps = 1200) => {
  const W = 3000, LINE = 400;
  const lv = level({ width: W, height: 1000, contentEmPx: 14, platforms: [{ x0: 0, x1: W, y: LINE, blockId: 0, charStart: 0, charEnd: 6, kind: "line" }] });
  const p = createPhysics({ level: lv, physics: DEFAULT_PROP_PHYSICS, gravityPx: G, rng: seededRng(seed), pieces: LETTER_PIECE_PHYSICS });
  p.setJayMatter(DEFAULT_JAY_MATTER);
  const rng = seededRng(seed + 7);
  let x = 200;
  for (let w = 0; w < 12; w++) {
    const s = 20 * (0.5 + rng() * 1.5), n = 3 + Math.floor(rng() * 5);
    p.addCompound(Array.from({ length: n }, (_, i): NewAtom => ({ key: `w${w}l${i}`, x: x + i * s * 0.6 + s * 0.3, y: LINE - s / 2, w: s * 0.6, h: s, group: `w${w}` })));
    x += n * s * 0.6 + 14;
  }
  const world = createWorld(lv, DEFAULT_TUNING, { x: 120, y: LINE - DEFAULT_TUNING.wizardHeight });
  const watch = watcher(p, lv, LETTER_PIECE_PHYSICS);
  for (let i = 0; i < steps; i++) {
    const k = i % 20;
    const melee = { active: k < GROUND_KICK.startupTicks + GROUND_KICK.activeTicks + 2 ? { tick: k, facing: 1 as const, struck: false } : null, buffered: 0 };
    gameStep(p, world, melee, i === 0 ? [{ t: "move", x: 1 }] : []);
    // The kick's sweep of attached words, once per kick at its first active tick (play.ts).
    let struck = false;
    if (k === GROUND_KICK.startupTicks) { const r = kickRecord(world.wizard, melee, LETTER_PIECE_PHYSICS); if (r) struck = p.strike(r, open).hit !== "none"; }
    watch.after(i, struck);
  }
  return watch.broken;
};
/** One game step in play.ts's order: his weight and body, the boot, the props, then him. */
const gameStep = (p: Physics, world: World, melee: Parameters<Physics["setKick"]>[1], commands: Command[]) => {
  p.bear(loadOf(world, DEFAULT_JAY_MATTER.jayMassKg));
  p.setJay(jayBodyOf(world.wizard));
  p.setKick(world.wizard, melee);
  p.step(open);
  world.surfaces = p.surfaces();
  world.contacts = p.jayContacts();
  step(world, commands, FIXED_DT);
};

describe("P2 exit 2: no piece gains speed from nowhere, and none leaves the page", () => {
  // Without the fix these seeds sent a letter resting against the page's right side through it
  // at the boot's speed (984 and 1,189 px/s in one step), then down past the page's bottom.
  for (const seed of [2, 5, 22]) it(`the 04 kick, walking into the page's side (seed ${seed})`, () => {
    expect(kickRun(seed)).toEqual([]);
  });

  it("a letter falling with him under his feet falls at g, not pressed by his weight (it was 11 g)", () => {
    const lv = level({ width: 1000, height: 3000, contentEmPx: 14, platforms: [{ x0: 0, x1: 1000, y: 2900, blockId: 0, charStart: 0, charEnd: 6, kind: "line" }] });
    const p = createPhysics({ level: lv, physics: DEFAULT_PROP_PHYSICS, gravityPx: G, rng: seededRng(1), pieces: LETTER_PIECE_PHYSICS });
    p.setJayMatter(DEFAULT_JAY_MATTER);
    // A loose word (0.94 kg) with him standing on it, high above the floor.
    const id = p.addProp({ kind: "word", x: 500, y: 300, w: 60, h: 20 })!;
    p.placeProp(id, 500, 300);
    const world = createWorld(lv, DEFAULT_TUNING, { x: 500 - DEFAULT_TUNING.wizardWidth / 2, y: 290 - DEFAULT_TUNING.wizardHeight });
    const watch = watcher(p, lv, LETTER_PIECE_PHYSICS);
    let rode = 0;
    for (let i = 0; i < 40; i++) {
      gameStep(p, world, { active: null, buffered: 0 }, []);
      if (loadOf(world, 70)) rode++;
      watch.after(i, false);
    }
    expect(rode, "he stood on it as it fell").toBeGreaterThan(5);
    expect(watch.broken).toEqual([]);
  });

  it("planted: a piece moved off the page, and one sent flying with nothing striking it, both break it", () => {
    const lv = level({ width: 1000, height: 1000, contentEmPx: 14, platforms: [{ x0: 0, x1: 1000, y: 400, blockId: 0, charStart: 0, charEnd: 6, kind: "line" }] });
    const p = createPhysics({ level: lv, physics: DEFAULT_PROP_PHYSICS as PropPhysics, gravityPx: G, rng: seededRng(1), pieces: LETTER_PIECE_PHYSICS });
    p.addCompound([{ key: "a", x: 500, y: 391, w: 10, h: 18, group: "a" }]);
    p.addCompound([{ key: "b", x: 300, y: 391, w: 10, h: 18, group: "b" }]);
    p.strike({ from: { x: 520, y: 391 }, to: { x: 504, y: 391 }, v: { x: -700, y: 0 }, mass: 2 }, open);
    p.strike({ from: { x: 320, y: 391 }, to: { x: 304, y: 391 }, v: { x: -700, y: 0 }, mass: 2 }, open);
    const watch = watcher(p, lv, LETTER_PIECE_PHYSICS);
    // Struck, they slide and stop: nothing broken.
    for (let i = 0; i < 180; i++) { p.step(open); watch.after(i, i === 0); }
    expect(watch.broken).toEqual([]);
    const [first, second] = p.compounds().loose;
    p.placeProp(first!, 500, 1200);
    p.throwProp(second!, 0, -p.speedCapPx);
    p.step(open); watch.after(180, false);
    expect(watch.broken.join("\n")).toMatch(/left the page/);
    expect(watch.broken.join("\n")).toMatch(/at \d+ px\/s, at most \d+/);
  });
});
