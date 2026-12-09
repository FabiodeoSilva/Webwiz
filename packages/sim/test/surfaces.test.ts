// Props are tangible (ADR-023, decision 3): resting and flying props are one-way,
// moving surfaces for the wizard. He lands on one from above, stands on it while it
// moves (carried along), jumps off it with its velocity added, and drops through it
// with down. Rising into one from below or walking into its side passes through.
// A carried prop isn't a surface. Thin rules are one-way platforms (decision 4).
import type { PropPhysics, Tuning } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { FIXED_DT, buildLevel, createPhysics, createWorld, step, type Command, type LevelInput, type PropSurface, type StepEvent, type World } from "../src/index.js";

// The tests' own numbers (sim imports content for types only).
const TUNING: Tuning = {
  density: "A",
  wizardWidth: 18,
  wizardHeight: 44,
  walkSpeed: 220,
  runSpeed: 220,
  runRampTime: 0.4,
  groundAccel: 2400,
  airAccel: 1400,
  groundFriction: 2600,
  gravity: 2200,
  fallGravityMultiplier: 1,
  jumpSpeed: 720,
  jumpCut: 0.45,
  maxFallSpeed: 1100,
  coyoteTime: 0.1,
  jumpBuffer: 0.12,
  fallThroughSpeed: 650,
  airJumps: 0,
  holeFeetFraction: 0.6,
  healAfter: 15,
};
const PHYS: PropPhysics = {
  density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 },
  friction: 0.6,
  restitution: 0,
  throwSpeedMax: 1400,
  throwSpin: 6,
  staticMarginPx: 160,
  maxStaticBodies: 300,
  maxDynamicProps: 30,
  hitSpeedMin: 150,
};
const level = (input: Partial<LevelInput> = {}) => buildLevel({ platforms: [], solids: [], width: 2000, height: 3000, contentEmPx: 14, ...input });
const feet = (w: World) => w.wizard.y + w.wizard.h;
/** A prop's top edge: x0..x1 at y, moved by (dx, dy) this step. */
const surface = (id: number, x0: number, x1: number, y: number, dx = 0, dy = 0, vx = dx / FIXED_DT, vy = dy / FIXED_DT): PropSurface => ({ id, x0, x1, y, yBefore: y - dy, dx, vx, vy });
/** Steps with a surface that moves by (dx, dy) each step from where it starts. */
const ride = (world: World, steps: number, start: PropSurface, commands: (i: number) => Command[] = () => []) => {
  const events: StepEvent[] = [];
  let s = start;
  for (let i = 0; i < steps; i++) {
    world.surfaces = [s];
    events.push(...step(world, commands(i), FIXED_DT));
    s = { ...s, x0: s.x0 + s.dx, x1: s.x1 + s.dx, yBefore: s.y, y: s.y + (s.y - s.yBefore) };
  }
  return { events, last: s };
};

describe("props as surfaces", () => {
  it("lands on a resting prop from above, with an event for its wobble", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 300 });
    const { events } = ride(world, 60, surface(7, 80, 160, 400));
    expect(world.wizard.onGround).toBe(true);
    expect(world.wizard.ground).toEqual({ kind: "prop", id: 7 });
    expect(feet(world)).toBeCloseTo(400, 6);
    expect(world.wizard.anchor).toBeNull();
    const landed = events.find((e) => e.t === "landedOnProp");
    expect(landed).toMatchObject({ t: "landedOnProp", prop: 7 });
    expect((landed as { speed: number }).speed).toBeGreaterThan(0);
  });

  it("stands on a falling prop: carried down and along with it", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 356 });
    ride(world, 5, surface(3, 80, 160, 400)); // land first
    expect(world.wizard.ground).toEqual({ kind: "prop", id: 3 });
    const x = world.wizard.x;
    const { last } = ride(world, 30, surface(3, 80, 160, 400, 2, 6)); // 120 px/s sideways, 360 px/s down
    expect(world.wizard.onGround).toBe(true);
    expect(feet(world)).toBeCloseTo(last.yBefore, 6);
    expect(world.wizard.x).toBeCloseTo(x + 60, 6);
  });

  it("jumps off a prop in flight with its velocity added", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 356 });
    ride(world, 5, surface(3, 80, 160, 400));
    const { events } = ride(world, 2, surface(3, 80, 160, 400, 5, -4), (i) => (i === 1 ? [{ t: "jump", down: true }] : []));
    expect(events.some((e) => e.t === "jumped")).toBe(true);
    expect(world.wizard.onGround).toBe(false);
    expect(world.wizard.vx).toBeCloseTo(300, 6); // the prop's 300 px/s sideways
    expect(world.wizard.vy).toBeLessThan(-TUNING.jumpSpeed + 1); // and its rise
  });

  it("falls when the prop under him goes (carried away, healed)", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 356 });
    ride(world, 5, surface(3, 80, 160, 400));
    world.surfaces = [];
    step(world, [], FIXED_DT);
    expect(world.wizard.onGround).toBe(false);
  });

  it("walks off a prop's end", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 356 });
    ride(world, 5, surface(3, 80, 160, 400));
    ride(world, 30, surface(3, 80, 160, 400), () => [{ t: "move", x: 1 }]);
    expect(world.wizard.x).toBeGreaterThan(160);
    expect(world.wizard.onGround).toBe(false);
  });

  it("drops through a prop with down, and doesn't land on it again", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 356 });
    ride(world, 5, surface(3, 80, 160, 400));
    ride(world, 20, surface(3, 80, 160, 400), (i) => (i === 0 ? [{ t: "crouch", down: true }] : []));
    expect(world.wizard.onGround).toBe(false);
    expect(feet(world)).toBeGreaterThan(400);
  });

  it("passes up through a prop from below, then lands on it", () => {
    const world = createWorld(level({ platforms: [{ x0: 0, x1: 400, y: 500, blockId: 0, charStart: 0, charEnd: 9, kind: "line" }] }), TUNING, { x: 100, y: 456 });
    ride(world, 5, surface(3, 80, 160, 440));
    expect(world.wizard.ground?.kind).toBe("platform");
    ride(world, 90, surface(3, 80, 160, 440), (i) => (i === 0 ? [{ t: "jump", down: true }] : []));
    expect(world.wizard.ground).toEqual({ kind: "prop", id: 3 });
  });

  it("walks through a prop's side", () => {
    const world = createWorld(level({ platforms: [{ x0: 0, x1: 900, y: 500, blockId: 0, charStart: 0, charEnd: 9, kind: "line" }] }), TUNING, { x: 100, y: 456 });
    ride(world, 60, surface(3, 200, 260, 470), () => [{ t: "move", x: 1 }]);
    expect(world.wizard.x).toBeGreaterThan(300);
    expect(world.wizard.ground?.kind).toBe("platform");
  });
});

describe("thin rules", () => {
  it("are one-way: jumped up through from below, then stood on", () => {
    const rule = { x0: 0, x1: 600, y: 420, blockId: -1, charStart: 0, charEnd: 0, kind: "rule" } as const;
    const floor = { x0: 0, x1: 600, y: 500, blockId: 0, charStart: 0, charEnd: 9, kind: "line" } as const;
    const world = createWorld(level({ platforms: [rule, floor] }), TUNING, { x: 100, y: 456 });
    for (let i = 0; i < 5; i++) step(world, [], FIXED_DT);
    for (let i = 0; i < 90; i++) step(world, i === 0 ? [{ t: "jump", down: true }] : [], FIXED_DT);
    expect(world.wizard.ground).toEqual({ kind: "platform", id: 0 });
    expect(feet(world)).toBeCloseTo(420, 6);
    expect(world.wizard.anchor).toBeNull(); // a rule holds no characters
  });
});

describe("the physics' prop surfaces", () => {
  const phys = () => createPhysics({ level: level({ platforms: [{ x0: 0, x1: 2000, y: 600, blockId: 0, charStart: 0, charEnd: 9, kind: "line" }] }), physics: { ...PHYS, throwSpin: 0 }, gravityPx: TUNING.gravity, rng: seededRng(1) });
  it("gives each uncarried prop's top edge, with how it moved this step", () => {
    const p = phys();
    const a = p.addProp({ kind: "word", x: 300, y: 200, w: 80, h: 20 })!;
    p.throwProp(a, 0, 0);
    p.step();
    const [s] = p.surfaces();
    const st = p.prop(a);
    expect(s!.id).toBe(a);
    expect(s!.y).toBeLessThanOrEqual(st.y - 10 + 1e-6);
    expect(s!.y).toBeGreaterThan(s!.yBefore); // falling
    expect(s!.x1 - s!.x0).toBeGreaterThanOrEqual(80 - 1e-6);
    const b = p.addProp({ kind: "word", x: 600, y: 200, w: 80, h: 20 })!;
    p.carry(b, 600, 150);
    p.step();
    expect(p.surfaces().map((q) => q.id)).toEqual([a]); // a carried prop isn't a surface
  });
  it("a push wakes a resting prop and moves it down", () => {
    const p = phys();
    const a = p.addProp({ kind: "word", x: 300, y: 560, w: 80, h: 20 })!;
    p.throwProp(a, 0, 0);
    for (let i = 0; i < 240; i++) p.step();
    expect(p.prop(a).sleeping).toBe(true);
    p.push(a, 400);
    expect(p.prop(a).sleeping).toBe(false);
  });
});
