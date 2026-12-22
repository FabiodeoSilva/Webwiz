// Ledge grab (ADR-025, decisions 1 to 4; M2 plan, B2). Ledges are a solid's top
// corners and the ends of a line or rule; falling past one with a side within
// ledgeReach catches it. Up (jump) climbs, down lets go. Levels are built by hand;
// time advances in 1/60 s steps.
import type { Tuning } from "@webwiz/content";
import { describe, expect, it } from "vitest";
import { FIXED_DT, buildLevel, createWorld, groundOf, onGround, step, type Command, type LevelInput, type PlatformInput, type StepEvent, type Wizard, type World } from "../src/index.js";

// The tests' own copy of the tuning, so they don't move when the owner retunes content.
const TUNING: Tuning = {
  maxSlopeDeg: 50,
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
  fallGravityMultiplier: 1.7,
  jumpSpeed: 720,
  jumpCut: 0.45,
  maxFallSpeed: 1100,
  coyoteTime: 0.1,
  jumpBuffer: 0.12,
  fallThroughSpeed: 650,
  airJumps: 0,
  holeFeetFraction: 0.6,
  healAfter: 15,
  wallSlideSpeed: 160,
  wallJumpSpeed: 760,
  wallJumpAngle: 60,
  wallJumpLock: 0.12,
  ledgeReach: 10,
  ledgeLetGoLock: 0.25,
  sprintSpeed: 420,
  crouchSpeed: 110,
  crouchHeight: 26,
  slideFriction: 500,
  bugMax: 5,
  bugSpawnEvery: 2,
  bugSpawnRange: 500,
  bugSpeed: 45,
  bugChaseSpeed: 90,
  hearts: 3,
  hurtInvulnerable: 1.2,
  knockbackSpeed: 380,
  squashSpeed: 250,
  spiderMax: 2,
  spiderSpawnEvery: 6,
  spiderSpeed: 40,
  spiderDropSpeed: 160,
  spiderClimbSpeed: 70,
  spiderChaseLines: 2,
  silkCutSpeed: 120,
};

const level = (input: Partial<LevelInput> = {}) =>
  buildLevel({ platforms: [], solids: [], width: 2000, height: 3000, contentEmPx: 14, ...input });

/** A solid box whose top-left corner is at (500, 2000), down to the floor. */
const BOX = { x: 500, y: 2000, w: 100, h: 1000, blockId: 0 };
const line = (x0: number, x1: number, y: number): PlatformInput => ({ x0, x1, y, blockId: 0, charStart: 0, charEnd: 10, kind: "line" });

/** The ledge he hangs from (its end, top and side), or null. */
const ledge = (w: Wizard) => (w.contact.kind === "ledge" ? { x: w.contact.corner.x, y: w.contact.corner.y, side: w.contact.side } : null);

const run = (world: World, seconds: number, commands: Command[] = []): StepEvent[] => {
  const events: StepEvent[] = [];
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) events.push(...step(world, i === 0 ? commands : [], FIXED_DT));
  return events;
};

/** Falls from 100 px above the box's top with his right side at x (the corner is at 500). */
const fallBeside = (rightEdge = 500, tuning: Tuning = TUNING, input: Partial<LevelInput> = { solids: [BOX] }) =>
  createWorld(level(input), tuning, { x: rightEdge - 18, y: 1900 });

/** Hanging from the box's top-left corner. */
const hanging = (tuning: Tuning = TUNING, input: Partial<LevelInput> = { solids: [BOX] }) => {
  const world = fallBeside(500, tuning, input);
  run(world, 1);
  expect(ledge(world.wizard)).not.toBeNull();
  return world;
};

describe("ledge grab", () => {
  it("falling past a solid's top corner catches it: he hangs beside it, his top at its top, and stays", () => {
    const world = hanging();
    const w = world.wizard;
    expect(ledge(w)).toEqual({ x: 500, y: 2000, side: 1 });
    expect(w.x + w.w).toBeCloseTo(500, 6);
    expect(w.y).toBeCloseTo(2000, 6);
    run(world, 1);
    expect(w.y).toBeCloseTo(2000, 6);
    expect([w.vx, w.vy, onGround(w)]).toEqual([0, 0, false]);
  });

  it("catches the right-hand corner too, facing it", () => {
    const world = createWorld(level({ solids: [BOX] }), TUNING, { x: 600, y: 1900 });
    run(world, 1);
    expect(ledge(world.wizard)).toEqual({ x: 600, y: 2000, side: -1 });
    expect(world.wizard.x).toBeCloseTo(600, 6);
    expect(world.wizard.facing).toBe(-1);
  });

  it("reaches a corner within ledgeReach, and snaps to it; beyond it he falls past", () => {
    const near = fallBeside(494);
    run(near, 1);
    expect(near.wizard.x + near.wizard.w).toBeCloseTo(500, 6);
    expect(ledge(near.wizard)).not.toBeNull();
    const far = fallBeside(488);
    run(far, 2);
    expect(ledge(far.wizard)).toBeNull();
    expect(far.wizard.y + far.wizard.h).toBe(3000);
  });

  it("the end of a line is a ledge", () => {
    const end = fallBeside(500, TUNING, { platforms: [line(500, 800, 2000)] });
    run(end, 1);
    expect(ledge(end.wizard)).toEqual({ x: 500, y: 2000, side: 1 });
  });

  it("B2-04: a hole wider than he is: both cut ends are ledges, and he hangs inside the hole", () => {
    const holed = () => {
      const l = level({ platforms: [line(300, 800, 2000)] });
      l.addHole(1, [{ x: 400, y: 1990, w: 60, h: 20 }]); // cut ends at 400 and 460
      return l;
    };
    const right = createWorld(holed(), TUNING, { x: 441, y: 1900 }); // his right side by the cut end at 460
    run(right, 1);
    expect(ledge(right.wizard)).toEqual({ x: 460, y: 2000, side: 1 });
    expect(right.wizard.x).toBe(442);
    const left = createWorld(holed(), TUNING, { x: 401, y: 1900 }); // his left side by the cut end at 400
    run(left, 1);
    expect(ledge(left.wizard)).toEqual({ x: 400, y: 2000, side: -1 });
    expect(left.wizard.x).toBe(400);
  });

  it("B2-04: a hole that cuts a line's end: the new cut end is the ledge", () => {
    const l = level({ platforms: [line(500, 800, 2000)] });
    l.addHole(1, [{ x: 490, y: 1990, w: 40, h: 20 }]); // the end now at 530
    const world = fallBeside(530, TUNING, { platforms: [] });
    world.level = l;
    run(world, 1);
    expect(ledge(world.wizard)).toEqual({ x: 530, y: 2000, side: 1 });
  });

  it("two lines end to end at one height are one surface: no ledge between them", () => {
    const world = fallBeside(500, TUNING, { platforms: [line(300, 490, 2000), line(500, 800, 2000)] });
    run(world, 2);
    expect(ledge(world.wizard)).toBeNull();
  });

  it("a hole narrower than he is has no ledges: he drops through it", () => {
    const l = level({ platforms: [line(300, 800, 2000)] });
    l.addHole(1, [{ x: 440, y: 1990, w: 14, h: 20 }]); // wider than his feet box, narrower than him
    const world = createWorld(l, TUNING, { x: 438, y: 1900 });
    run(world, 2);
    expect(ledge(world.wizard)).toBeNull();
    expect(world.wizard.y + world.wizard.h).toBe(3000);
  });

  it("isn't caught on the way up, only falling past", () => {
    const low = { ...BOX, y: 2900, h: 100 };
    const world = createWorld(level({ solids: [low] }), TUNING, { x: 482, y: 3000 - 44 });
    step(world, [{ t: "jump", down: true }], FIXED_DT);
    let rising = true;
    for (let i = 0; i < 120 && !ledge(world.wizard); i++) {
      step(world, [], FIXED_DT);
      if (world.wizard.vy >= 0) rising = false;
      if (rising) expect(ledge(world.wizard)).toBeNull();
    }
    expect(ledge(world.wizard)).toEqual({ x: 500, y: 2900, side: 1 });
  });

  it("holding down falls past every ledge", () => {
    const world = fallBeside();
    step(world, [{ t: "crouch", down: true }], FIXED_DT);
    run(world, 2);
    expect(ledge(world.wizard)).toBeNull();
    expect(world.wizard.y + world.wizard.h).toBe(3000);
  });

  it("a corner with a solid standing on it isn't a ledge", () => {
    const lid = { x: 505, y: 1990, w: 95, h: 10, blockId: 1 };
    const world = fallBeside(500, { ...TUNING, ledgeReach: 4 }, { solids: [BOX, lid] });
    run(world, 2);
    expect(ledge(world.wizard)).toBeNull();
  });

  it("gives the air jump back", () => {
    const world = fallBeside(500, { ...TUNING, airJumps: 1 });
    step(world, [{ t: "jump", down: true }], FIXED_DT); // spent in the air
    expect(world.wizard.airJumpsLeft).toBe(0);
    run(world, 1.5, [{ t: "jump", down: false }]);
    expect(ledge(world.wizard)).not.toBeNull();
    expect(world.wizard.airJumpsLeft).toBe(1);
  });
});

describe("climbing and letting go", () => {
  it("jump climbs: he stands on top of the solid", () => {
    const world = hanging();
    const events = run(world, 0.5, [{ t: "jump", down: true }]);
    const w = world.wizard;
    expect(events).toContainEqual({ t: "landed" });
    expect(ledge(w)).toBeNull();
    expect(onGround(w)).toBe(true);
    expect(groundOf(w)).toEqual({ kind: "solid", id: 0 });
    expect(w.y + w.h).toBeCloseTo(2000, 6);
    expect(w.x).toBeGreaterThanOrEqual(500);
  });

  it("climbs onto a line's end too", () => {
    const world = hanging(TUNING, { platforms: [line(500, 800, 2000)] });
    run(world, 0.5, [{ t: "jump", down: true }]);
    expect(groundOf(world.wizard)).toEqual({ kind: "platform", id: 0 });
    expect(world.wizard.y + world.wizard.h).toBeCloseTo(2000, 6);
  });

  it("a jump pressed just before the catch climbs at once (jump buffering applies to ledges)", () => {
    const world = fallBeside();
    while (world.wizard.y < 1995) step(world, [], FIXED_DT);
    step(world, [{ t: "jump", down: true }], FIXED_DT);
    run(world, 0.2);
    expect(onGround(world.wizard)).toBe(true);
    expect(groundOf(world.wizard)).toEqual({ kind: "solid", id: 0 });
  });

  it("down lets go, and he isn't caught again by the line end just below", () => {
    const world = hanging(TUNING, { platforms: [line(500, 800, 2000), line(500, 800, 2020)] });
    step(world, [{ t: "crouch", down: true }], FIXED_DT);
    expect(ledge(world.wizard)).toBeNull();
    run(world, 2, [{ t: "crouch", down: false }]);
    expect(world.wizard.y + world.wizard.h).toBe(3000);
  });

  it("lets go when the ledge goes (a hole takes the solid out)", () => {
    const world = hanging();
    world.level.addHole(1, [{ x: 500, y: 2000, w: 100, h: 1000 }]);
    run(world, 0.2);
    expect(ledge(world.wizard)).toBeNull();
    expect(world.wizard.y).toBeGreaterThan(2000);
  });

  it("is deterministic", () => {
    const go = () => {
      const world = fallBeside(495, { ...TUNING, airJumps: 1 }, { solids: [BOX], platforms: [line(200, 480, 2400)] });
      const trace: number[] = [];
      const script: Record<number, Command[]> = { 70: [{ t: "crouch", down: true }], 72: [{ t: "crouch", down: false }], 90: [{ t: "move", x: -1 }] };
      for (let i = 0; i < 240; i++) {
        step(world, script[i] ?? [], FIXED_DT);
        trace.push(world.wizard.x, world.wizard.y);
      }
      return trace;
    };
    expect(go()).toEqual(go());
  });
});
