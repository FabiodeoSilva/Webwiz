// M3 combat prototype: bugs. Plain data in sim, stepped after the wizard; the seeded
// generator places them. Spawned on lines in view near him, at most bugMax; they crawl
// along their line and turn at its ends, step toward him on his line, fall through a
// hole (and are gone), and a touch costs a heart, with knockback and a safe spell.
import { describe, expect, it } from "vitest";
import { FIXED_DT, createSwarm, createWorld, stepBugs, step, type Bug, type BugEvent, type PlatformInput, type Rect, type Swarm, type World } from "../src/index.js";
import { TUNING, level } from "./support/movement.js";

/** mulberry32: the tests' own seeded generator (sim takes one as an argument). */
const seededRng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const line = (x0: number, x1: number, y: number, blockId = 0): PlatformInput => ({ x0, x1, y, blockId, charStart: 0, charEnd: 10, kind: "line" });
const VIEW: Rect = { x: 0, y: 0, w: 2000, h: 3000 };
const bug = (over: Partial<Bug>): Bug => ({ id: 1, x: 0, y: 0, w: 14, h: 8, dir: 1, platform: 0, vy: 0, falling: false, ...over });
/** One sim step of the wizard, then of the bugs. */
const tick = (world: World, swarm: Swarm, rng = seededRng(1)): BugEvent[] => {
  step(world, [], FIXED_DT);
  return stepBugs(world, swarm, VIEW, rng, FIXED_DT);
};
const ticks = (world: World, swarm: Swarm, seconds: number) => {
  const out: BugEvent[] = [];
  for (let i = 0; i < seconds / FIXED_DT; i++) out.push(...tick(world, swarm));
  return out;
};
/** The wizard standing on the floor at x, the bugs not spawning on their own. */
const scene = (platforms: PlatformInput[], x = 1000, tuning = { ...TUNING, bugSpawnEvery: 1000 }) => {
  const world = createWorld(level({ platforms: [line(0, 2000, 2000, 99), ...platforms], width: 2000, height: 3000 }), tuning, { x, y: 2000 - 44 });
  step(world, [], FIXED_DT);
  const swarm = createSwarm(tuning);
  swarm.spawnIn = 1000;
  return { world, swarm };
};

describe("spawning", () => {
  it("on lines in view near him, never more than bugMax, each on its line's top", () => {
    const platforms = Array.from({ length: 8 }, (_, i) => line(600 + i * 40, 900 + i * 40, 1600 + i * 40, i + 1));
    const tuning = { ...TUNING, bugSpawnEvery: 0.1 };
    const world = createWorld(level({ platforms: [line(0, 2000, 2000, 99), ...platforms], width: 2000, height: 3000 }), tuning, { x: 1000, y: 2000 - 44 });
    const swarm = createSwarm(tuning);
    const rng = seededRng(7);
    for (let i = 0; i < 600; i++) {
      step(world, [], FIXED_DT);
      stepBugs(world, swarm, VIEW, rng, FIXED_DT);
      expect(swarm.bugs.length).toBeLessThanOrEqual(tuning.bugMax);
    }
    expect(swarm.bugs.length).toBe(tuning.bugMax);
    for (const b of swarm.bugs) {
      const p = world.level.platforms[b.platform as number];
      expect(p).toBeDefined();
      expect(b.y + b.h).toBeCloseTo((p as PlatformInput).y);
      expect(Math.abs(b.x + b.w / 2 - (world.wizard.x + world.wizard.w / 2))).toBeLessThanOrEqual(tuning.bugSpawnRange);
    }
  });

  it("frees slots occupied by distant enemies above a scrolled viewport", () => {
    const { world, swarm } = scene([line(300, 1600, 100, 1)], 1000);
    swarm.bugs.push(bug({ x: 1000, y: 92, platform: 1 }));
    const events = stepBugs(world, swarm, { x: 0, y: 1500, w: 2000, h: 800 }, seededRng(1), FIXED_DT);
    expect(events).toContainEqual({ t: "bugGone", id: 1, how: "far" });
    expect(swarm.bugs).toEqual([]);
  });

  it("the same seed, the same bugs", () => {
    const run = () => {
      const { world, swarm } = scene([line(700, 1300, 1900, 1)], 1000, { ...TUNING, bugSpawnEvery: 0.2 });
      swarm.spawnIn = 0;
      const rng = seededRng(42);
      for (let i = 0; i < 120; i++) {
        step(world, [], FIXED_DT);
        stepBugs(world, swarm, VIEW, rng, FIXED_DT);
      }
      return JSON.stringify(swarm.bugs);
    };
    expect(run()).toBe(run());
  });
});

describe("crawling", () => {
  it("along its line, turning at the line's ends", () => {
    const { world, swarm } = scene([line(300, 400, 1500, 1)], 700);
    swarm.bugs.push(bug({ x: 380, y: 1492, dir: 1, platform: 1 }));
    ticks(world, swarm, 1);
    const b = swarm.bugs[0] as Bug;
    expect(b.dir).toBe(-1);
    expect(b.x).toBeGreaterThanOrEqual(300);
    expect(b.x + b.w).toBeLessThanOrEqual(400);
    ticks(world, swarm, 4);
    expect(swarm.bugs[0]?.x).toBeGreaterThanOrEqual(300);
    expect(swarm.bugs[0]?.falling).toBe(false);
  });

  it("toward the wizard when he's on its line, at chase speed", () => {
    const { world, swarm } = scene([], 1000);
    swarm.bugs.push(bug({ x: 600, y: 1992, dir: -1, platform: 0 }));
    const before = 600;
    ticks(world, swarm, 0.5);
    const b = swarm.bugs[0] as Bug;
    expect(b.dir).toBe(1);
    expect(b.x - before).toBeCloseTo(TUNING.bugChaseSpeed * 0.5, 0);
  });

  it("into a hole: it falls off the page and is gone", () => {
    const { world, swarm } = scene([line(300, 600, 1500, 1)], 700);
    world.level.addHole(5, [{ x: 400, y: 1490, w: 30, h: 12 }]);
    swarm.bugs.push(bug({ x: 350, y: 1492, dir: 1, platform: 1 }));
    const events = ticks(world, swarm, 3);
    expect(events).toContainEqual({ t: "bugGone", id: 1, how: "fell" });
    expect(swarm.bugs).toEqual([]);
  });
});

describe("hurting", () => {
  it("a touch costs a heart, knocks him away from the bug, and he's safe for hurtInvulnerable", () => {
    const { world, swarm } = scene([], 1000);
    swarm.bugs.push(bug({ x: 1010, y: 1992, dir: -1, platform: 0 }));
    const events = tick(world, swarm);
    expect(events).toContainEqual({ t: "hurt", hearts: TUNING.hearts - 1 });
    expect(world.wizard.contact.kind).toBe("air");
    expect(world.wizard.vx).toBeLessThan(0); // away from the bug, on his right
    expect(world.wizard.vy).toBeLessThan(0);
    // Touching it again within the safe spell costs nothing.
    swarm.bugs[0] = bug({ x: world.wizard.x, y: world.wizard.y + 10, platform: null, dir: 1 });
    const again = tick(world, swarm);
    expect(again.some((e) => e.t === "hurt")).toBe(false);
    expect(swarm.hearts).toBe(TUNING.hearts - 1);
  });

  it("at zero hearts: bugged out, once", () => {
    const { world, swarm } = scene([], 1000);
    swarm.hearts = 1;
    swarm.bugs.push(bug({ x: 1010, y: 1992, dir: -1, platform: 0 }));
    const events = tick(world, swarm);
    expect(events).toContainEqual({ t: "hurt", hearts: 0 });
    expect(events).toContainEqual({ t: "buggedOut" });
  });
});
