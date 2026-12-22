// Wall slide and wall jump (ADR-025, decisions 1 to 3; M2 plan, B1). Walls are
// solids' sides and the level's left and right edges; text lines and one-way
// platforms aren't walls. Levels are built by hand; time advances in 1/60 s steps.
import type { Tuning } from "@webwiz/content";
import { describe, expect, it } from "vitest";
import { onGround, wallOf, FIXED_DT, buildLevel, createWorld, step, type Command, type LevelInput, type StepEvent, type World } from "../src/index.js";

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
  airJumps: 1,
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

/** A tall solid: its left side at x, 100 px wide, from the top to the floor. */
const wall = (x: number, blockId = 0) => ({ x, y: 0, w: 100, h: 3000, blockId });

const run = (world: World, seconds: number, commands: Command[] = []): StepEvent[] => {
  const events: StepEvent[] = [];
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) events.push(...step(world, i === 0 ? commands : [], FIXED_DT));
  return events;
};

/** A wizard in the air 2 px left of a wall at x 500, holding toward it, about to fall. */
const besideWall = (tuning: Tuning = TUNING, hold: -1 | 0 | 1 = 1) => {
  const world = createWorld(level({ solids: [wall(500)] }), tuning, { x: 500 - 18 - 2, y: 1000 });
  step(world, [{ t: "move", x: hold }], FIXED_DT);
  return world;
};

describe("wall slide", () => {
  it("holding toward a solid's side while falling caps the fall at wallSlideSpeed", () => {
    const world = besideWall();
    run(world, 1);
    expect(world.wizard.x + world.wizard.w).toBeCloseTo(500, 6);
    expect(wallOf(world.wizard)).toBe(1);
    expect(world.wizard.vy).toBe(TUNING.wallSlideSpeed);
  });

  it("doesn't slow a fall without holding toward the wall", () => {
    const world = besideWall(TUNING, 0);
    run(world, 0.4);
    expect(wallOf(world.wizard)).toBe(0);
    expect(world.wizard.vy).toBeGreaterThan(TUNING.wallSlideSpeed * 3);
  });

  it("doesn't slow a rise: a jump along the wall keeps its height", () => {
    const world = createWorld(level({ solids: [wall(500)], platforms: [] }), TUNING, { x: 500 - 18, y: 3000 - 44 });
    run(world, 0.1, [{ t: "move", x: 1 }]);
    step(world, [{ t: "jump", down: true }], FIXED_DT);
    const rising = world.wizard.vy;
    expect(rising).toBeLessThan(0);
    step(world, [], FIXED_DT);
    expect(world.wizard.vy).toBeLessThan(rising + TUNING.gravity * FIXED_DT + 1e-9);
    expect(world.wizard.vy).toBeLessThan(0);
  });

  it("the window's left and right edges are walls", () => {
    const right = createWorld(level(), TUNING, { x: 2000 - 18 - 1, y: 1000 });
    run(right, 1, [{ t: "move", x: 1 }]);
    expect(wallOf(right.wizard)).toBe(1);
    expect(right.wizard.vy).toBe(TUNING.wallSlideSpeed);
    const left = createWorld(level(), TUNING, { x: 1, y: 1000 });
    run(left, 1, [{ t: "move", x: -1 }]);
    expect(wallOf(left.wizard)).toBe(-1);
    expect(left.wizard.vy).toBe(TUNING.wallSlideSpeed);
  });

  it("text lines and one-way platforms aren't walls", () => {
    const line = { x0: 500, x1: 900, y: 1100, blockId: 0, charStart: 0, charEnd: 10, kind: "line" } as const;
    // Feet just under the line, beside its left end: falling past it, holding toward it.
    const world = createWorld(level({ platforms: [line] }), TUNING, { x: 500 - 18 - 1, y: 1100 - 44 + 4 });
    step(world, [{ t: "move", x: 1 }], FIXED_DT);
    for (let i = 0; i < 18; i++) {
      step(world, [], FIXED_DT);
      expect(wallOf(world.wizard)).toBe(0);
    }
    expect(world.wizard.vy).toBeGreaterThan(TUNING.wallSlideSpeed);
  });

  it("standing next to a wall isn't sliding", () => {
    const world = createWorld(level({ solids: [wall(500)] }), TUNING, { x: 500 - 18 - 1, y: 3000 - 44 });
    run(world, 0.5, [{ t: "move", x: 1 }]);
    expect(onGround(world.wizard)).toBe(true);
    expect(wallOf(world.wizard)).toBe(0);
  });
});

describe("wall jump", () => {
  const angle = (TUNING.wallJumpAngle * Math.PI) / 180;

  it("kicks off away from the wall at wallJumpAngle and wallJumpSpeed", () => {
    const world = besideWall();
    run(world, 0.5);
    const events = run(world, FIXED_DT, [{ t: "jump", down: true }]);
    expect(events).toContainEqual({ t: "jumped" });
    expect(wallOf(world.wizard)).toBe(0);
    expect(world.wizard.facing).toBe(-1);
    // One step of gravity after the kick; sideways the kick holds during the lock.
    expect(world.wizard.vx).toBeCloseTo(-TUNING.wallJumpSpeed * Math.cos(angle), 6);
    expect(world.wizard.vy).toBeCloseTo(-TUNING.wallJumpSpeed * Math.sin(angle) + TUNING.gravity * FIXED_DT, 6);
  });

  it("gives the air jump back", () => {
    const world = besideWall();
    world.wizard.airJumpsLeft = 0;
    run(world, 0.5);
    run(world, FIXED_DT, [{ t: "jump", down: true }]);
    expect(world.wizard.airJumpsLeft).toBe(TUNING.airJumps);
  });

  it("the lock keeps the kick: holding back toward the wall doesn't turn it round at once, nor re-grab it", () => {
    const world = besideWall();
    run(world, 0.5);
    run(world, FIXED_DT, [{ t: "jump", down: true }]); // still holding right, toward the wall
    const kick = world.wizard.vx;
    run(world, TUNING.wallJumpLock - 2 * FIXED_DT);
    expect(world.wizard.vx).toBe(kick);
    expect(wallOf(world.wizard)).toBe(0);
    // After the lock, holding toward it steers back and can catch the same wall again.
    run(world, 1);
    expect(wallOf(world.wizard)).toBe(1);
  });

  it("a jump pressed just before reaching the wall is buffered", () => {
    // No air jump to spend, so the press waits in the buffer.
    const world = createWorld(level({ solids: [wall(500)] }), { ...TUNING, airJumps: 0 }, { x: 500 - 18 - 12, y: 1000 });
    world.wizard.vx = 220;
    world.wizard.vy = 100;
    expect(run(world, FIXED_DT, [{ t: "move", x: 1 }, { t: "jump", down: true }])).toEqual([]);
    expect(world.wizard.x + world.wizard.w).toBeLessThan(500);
    const events = run(world, 4 * FIXED_DT);
    expect(events).toContainEqual({ t: "jumped" });
    expect(world.wizard.vx).toBeLessThan(0);
  });

  it("a jump just after letting go of the wall still kicks off it (coyote time)", () => {
    const world = besideWall();
    run(world, 0.5);
    run(world, FIXED_DT, [{ t: "move", x: 0 }]);
    expect(wallOf(world.wizard)).toBe(0);
    run(world, FIXED_DT, [{ t: "jump", down: true }]);
    expect(world.wizard.vx).toBeLessThan(0);
    expect(world.wizard.airJumpsLeft).toBe(TUNING.airJumps); // a wall jump, not the air jump
  });

  it("landing ends the slide", () => {
    const world = createWorld(level({ solids: [wall(500)] }), TUNING, { x: 500 - 18 - 1, y: 3000 - 200 });
    run(world, 2, [{ t: "move", x: 1 }]);
    expect(onGround(world.wizard)).toBe(true);
    expect(wallOf(world.wizard)).toBe(0);
  });

  it("landing ends the wall's coyote time: a second press after a ground jump is no wall kick", () => {
    const world = createWorld(level({ solids: [wall(500)] }), { ...TUNING, airJumps: 0 }, { x: 500 - 18 - 1, y: 3000 - 60 });
    step(world, [{ t: "move", x: 1 }], FIXED_DT);
    for (let i = 0; i < 60 && !onGround(world.wizard); i++) step(world, [], FIXED_DT); // slides down onto the floor
    expect(onGround(world.wizard)).toBe(true);
    step(world, [{ t: "move", x: -1 }, { t: "jump", down: true }], FIXED_DT); // a ground jump, away from the wall
    step(world, [{ t: "jump", down: false }], FIXED_DT);
    const vy = world.wizard.vy;
    expect(run(world, FIXED_DT, [{ t: "jump", down: true }])).toEqual([]); // no jump left: no kick either
    expect(world.wizard.vy).toBeGreaterThan(vy);
  });

  it("landing ends a wall jump's lock: holding a direction runs at once", () => {
    // A low wall: kick off it onto the floor close by, still inside the lock.
    const world = createWorld(level({ solids: [{ x: 500, y: 2960, w: 100, h: 40, blockId: 0 }] }), { ...TUNING, wallJumpLock: 0.4 }, { x: 500 - 18, y: 2960 - 44 - 10 });
    world.wizard.contact = { kind: "wall", side: 1, surface: { kind: "solid", id: 0 } };
    world.wizard.lastWall = 1;
    world.wizard.vy = 100;
    step(world, [{ t: "move", x: 1 }, { t: "jump", down: true }, { t: "jump", down: false }], FIXED_DT); // a short, cut kick
    for (let i = 0; i < 60 && !onGround(world.wizard); i++) step(world, [], FIXED_DT);
    expect(onGround(world.wizard)).toBe(true);
    expect(world.wizard.wallLock).toBe(0);
    step(world, [{ t: "move", x: -1 }], FIXED_DT);
    expect(world.wizard.vx).toBeLessThan(0);
  });

  it("a wall-jump chain climbs a 300 px shaft (M2 plan, B1: done when)", () => {
    // Two walls 60 px apart, from the floor up; the wizard starts on the floor between them.
    const world = createWorld(level({ solids: [wall(400), wall(560)] }), TUNING, { x: 520, y: 3000 - 44 });
    let toward: -1 | 1 = 1;
    step(world, [{ t: "move", x: toward }, { t: "jump", down: true }], FIXED_DT);
    let jumps = 0;
    for (let i = 0; i < 60 * 6 && jumps < 40; i++) {
      const commands: Command[] = [];
      if (wallOf(world.wizard) === toward) {
        toward = toward === 1 ? -1 : 1;
        commands.push({ t: "jump", down: false }, { t: "jump", down: true }, { t: "move", x: toward });
        jumps++;
      }
      step(world, commands, FIXED_DT);
      // Never inside a wall (no tunneling through the shaft's sides).
      expect(world.wizard.x).toBeGreaterThanOrEqual(500 - 1e-6);
      expect(world.wizard.x + world.wizard.w).toBeLessThanOrEqual(560 + 1e-6);
    }
    expect(3000 - (world.wizard.y + world.wizard.h)).toBeGreaterThan(300);
  });

  it("is deterministic", () => {
    const go = () => {
      const world = besideWall();
      run(world, 0.4);
      run(world, 0.5, [{ t: "jump", down: true }, { t: "move", x: -1 }]);
      return { ...world.wizard };
    };
    expect(go()).toEqual(go());
  });
});
