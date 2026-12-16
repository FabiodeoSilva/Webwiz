import { describe, expect, it } from "vitest";
import { FIXED_DT, GROUND_KICK, MELEE_TOTAL_TICKS, advanceMelee, createMelee, createSwarm, createWorld, meleePoint, meleePoseProgress, step, stepCombat, type Bug, type FoeBox, type Rect } from "../src/index.js";
import { TUNING, level } from "./support/movement.js";
import type { Command } from "@webwiz/protocol";

const scene = () => {
  const world = createWorld(level({ width: 800, height: 800, platforms: [{ x0: 0, x1: 800, y: 600, blockId: 0, charStart: 0, charEnd: 10, kind: "line" }] }), { ...TUNING, wizardWidth: 54 }, { x: 200, y: 600 - TUNING.wizardHeight });
  step(world, [], FIXED_DT);
  world.wizard.facing = 1;
  const melee = createMelee();
  const swarm = createSwarm(world.tuning);
  swarm.spawnIn = swarm.spiderSpawnIn = 1000;
  const bug = (id: number, dx = 0, dy = 0): Bug => {
    const p = meleePoint(world.wizard, 1);
    return { id, x: p.x - 7 + dx, y: p.y - 4 + dy, w: 14, h: 8, dir: -1, falling: false, platform: 0, vy: 0 };
  };
  const tick = (commands: Command[] = [], foes: FoeBox[] = [], enabled = true, before: Rect = world.wizard, old = new Map<number, Rect>()) =>
    advanceMelee(world, melee, commands, enabled, before, foes, old);
  const windup = () => { tick([{ t: "kick" }]); for (let i = 1; i < GROUND_KICK.startupTicks - 1; i++) tick(); };
  return { world, melee, swarm, tick, windup, bug };
};

describe("C1 fixed-tick melee intent", () => {
  it("starts while sprinting, retains root velocity, and reaches contact at tick 4", () => {
    const s = scene();
    s.world.wizard.vx = 420;
    s.windup();
    expect(s.melee.active?.tick).toBe(3);
    const foe = s.bug(7);
    expect(s.tick([], [foe])?.id).toBe(7);
    expect(s.world.wizard.vx).toBe(420);
    expect(s.melee.active?.tick).toBe(4);
    expect(meleePoseProgress(s.melee.active!)).toBeCloseTo(100 / 260);
    // Intent generation never mutates the world or a foe.
    expect(foe.id).toBe(7);
  });
  it("connects on later active ticks, once per entire strike", () => {
    const s = scene();
    s.windup();
    expect(s.tick()).toBeNull(); // first active tick misses
    expect(s.tick([], [s.bug(1)])?.id).toBe(1);
    expect(s.tick([], [s.bug(2)])).toBeNull();
    for (let i = 6; i < MELEE_TOTAL_TICKS; i++) expect(s.tick([], [s.bug(3)])).toBeNull();
    expect(s.melee.active).toBeNull();
  });
  it("does not connect after the active window", () => {
    const s = scene();
    s.windup();
    for (let i = 0; i < GROUND_KICK.activeTicks; i++) expect(s.tick()).toBeNull();
    expect(s.tick([], [s.bug(1)])).toBeNull();
  });
  it("sweeps the moving boot instead of sampling only endpoints", () => {
    const s = scene();
    s.windup();
    s.tick(); // attack is extended
    const before = { ...s.world.wizard };
    const foe = s.bug(1, 20);
    s.world.wizard.x += 40;
    expect(s.tick([], [foe], true, before, new Map([[foe.id, foe]]))?.id).toBe(1);
  });
  it("sweeps relative enemy motion as well as the boot", () => {
    const s = scene();
    s.windup(); s.tick();
    const prior = s.bug(1, 25);
    const after = s.bug(1, -25);
    expect(s.tick([], [after], true, s.world.wizard, new Map([[1, prior]]))?.id).toBe(1);
  });
  it("never hits behind Jay, out of range, or through a neighboring line", () => {
    const s = scene();
    s.world.level.addPlatforms([{ x0: 0, x1: 800, y: 598, blockId: 1, charStart: 0, charEnd: 10, kind: "line" }]);
    s.windup();
    expect(s.tick([], [s.bug(1, -75), s.bug(2, 50), s.bug(3, 0, 8)])).toBeNull();
  });
  it("chooses deterministically on a tie regardless of foe array order", () => {
    const s = scene();
    s.windup();
    expect(s.tick([], [s.bug(9), s.bug(3)])?.id).toBe(3);
  });
  it("locks direction while movement reverses, but ground loss or portal cancels", () => {
    const s = scene();
    s.windup();
    s.world.wizard.facing = -1;
    expect(s.tick([], [s.bug(1)])?.id).toBe(1);
    expect(s.melee.active?.facing).toBe(1);
    s.world.wizard.contact = { kind: "air" };
    s.tick();
    expect(s.melee.active).toBeNull();
    const p = scene(); p.windup(); p.tick([], [], false);
    expect(p.melee.active).toBeNull();
  });
  it("cannot hit through a solid wall", () => {
    const s = scene();
    const p = meleePoint(s.world.wizard, 1);
    s.world.level.addSolids([{ x: p.x - 4, y: p.y - 20, w: 2, h: 25, blockId: 0 }]);
    s.windup();
    expect(s.tick([], [s.bug(1)])).toBeNull();
  });
  it("buffers one late press and expires an early press", () => {
    const late = scene();
    late.tick([{ t: "kick" }]);
    for (let i = 1; i < 12; i++) late.tick();
    late.tick([{ t: "kick" }]); // tick 13, recovery
    late.tick(); late.tick(); // tick 15, complete
    expect(late.melee.active).toBeNull();
    late.tick();
    expect(late.melee.active?.tick).toBe(1);
    const early = scene();
    early.tick([{ t: "kick" }]); early.tick([{ t: "kick" }]);
    for (let i = 0; i < MELEE_TOTAL_TICKS; i++) early.tick();
    expect(early.melee.active).toBeNull();
  });
});

describe("C1 shared combat resolution", () => {
  it("runs and sprints into a strike in both directions, preserving deterministic movement", () => {
    const runMoving = (facing: -1 | 1, sprint: boolean) => {
      const world = createWorld(level({ width: 2000, height: 1000, platforms: [{ x0: 0, x1: 2000, y: 600, blockId: 0, charStart: 0, charEnd: 10, kind: "line" }] }),
        { ...TUNING, wizardWidth: 54, runSpeed: 290, sprintSpeed: 420 }, { x: 900, y: 600 - TUNING.wizardHeight });
      step(world, [{ t: "move", x: facing }, { t: "sprint", down: sprint }], FIXED_DT);
      for (let i = 0; i < 40; i++) step(world, [], FIXED_DT);
      const speed = Math.abs(world.wizard.vx), melee = createMelee(), swarm = createSwarm(world.tuning);
      swarm.spawnIn = swarm.spiderSpawnIn = 999;
      const point = meleePoint(world.wizard, facing);
      const future = point.x + facing * ((speed + world.tuning.bugChaseSpeed) * 4 * FIXED_DT + 7);
      swarm.bugs.push({ id: 100, x: future - 7, y: point.y - 4, w: 14, h: 8, dir: facing === 1 ? -1 : 1, platform: 0, vy: 0, falling: false });
      const trace = [];
      for (let i = 0; i < MELEE_TOTAL_TICKS; i++) {
        const before = { ...world.wizard }, commands: Command[] = i === 0 ? [{ t: "kick" }] : [];
        step(world, commands, FIXED_DT);
        const frame = stepCombat(world, swarm, melee, commands, before, { x: 0, y: 0, w: 2000, h: 1000 }, () => 0.5, FIXED_DT, [], true);
        trace.push({ x: world.wizard.x, vx: world.wizard.vx, hearts: swarm.hearts, tick: melee.active?.tick, ...frame });
      }
      expect(trace.filter(f => f.impact)).toHaveLength(1);
      expect(trace.every(f => Math.abs(f.vx) > 80)).toBe(true);
      expect(swarm.hearts).toBe(world.tuning.hearts);
      expect(swarm.bugs).toHaveLength(0);
      return trace;
    };
    for (const facing of [-1, 1] as const) for (const sprint of [false, true])
      expect(runMoving(facing, sprint)).toEqual(runMoving(facing, sprint));
  });

  const run = (s: ReturnType<typeof scene>, commands: Command[] = [], hitters: { x: number; y: number; w: number; h: number; speed: number }[] = []) =>
    stepCombat(s.world, s.swarm, s.melee, commands, s.world.wizard, { x: 0, y: 0, w: 800, h: 800 }, () => 0.5, FIXED_DT, hitters, true);
  it("a prop and kick hitting the same bug produce one defeat, one confirmed impact and no contact damage", () => {
    const s = scene();
    run(s, [{ t: "kick" }]); run(s); run(s);
    const bug = s.bug(1);
    s.swarm.bugs.push(bug);
    const r = run(s, [], [{ ...bug, speed: 1000 }]);
    expect(r.events.filter(e => e.t === "bugGone")).toHaveLength(1);
    expect(r.impact?.id).toBe(1);
    expect(s.swarm.bugs).toHaveLength(0);
    expect(s.swarm.hearts).toBe(s.world.tuning.hearts);
  });
  it("counts safety down once regardless of both species being present", () => {
    const s = scene();
    s.swarm.safe = 1;
    s.swarm.bugs.push(s.bug(1, 80));
    s.swarm.spiders.push({ id: 2, x: 300, y: 590, w: 12, h: 10, mode: "crawl", ax: 0, ay: 0, len: 0, line: 0, wall: null, dir: 1, vy: 0 });
    run(s);
    expect(s.swarm.safe).toBeCloseTo(1 - FIXED_DT);
  });
  it("a surviving foe can still hurt Jay and interrupts his attack", () => {
    const s = scene();
    s.swarm.bugs.push(s.bug(1, -35));
    const r = run(s, [{ t: "kick" }]);
    expect(r.events.some(e => e.t === "hurt")).toBe(true);
    expect(s.melee.active).toBeNull();
    expect(s.swarm.hearts).toBe(s.world.tuning.hearts - 1);
  });
});
