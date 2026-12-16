// M3 part 2: spiders. Plain data in sim, stepped after the bugs; the seeded generator
// places them. They hang on silk under lines or crawl on solids' sides; they come
// after him only within spiderChaseLines lines (along the line, down the silk, up or
// down the wall); they climb back when he's gone; a thrown prop cuts the silk and the
// spider falls, lands on a line and crawls, or falls off the page through a hole.
import { describe, expect, it } from "vitest";
import {
  FIXED_DT,
  SILK_REST,
  SPIDER_H,
  SPIDER_W,
  createSwarm,
  createWorld,
  linesBetween,
  step,
  stepBugs,
  stepSpiders,
  type Hitter,
  type PlatformInput,
  type Rect,
  type SolidInput,
  type Spider,
  type SpiderEvent,
  type Swarm,
  type World,
} from "../src/index.js";
import { TUNING, level } from "./support/movement.js";

const seededRng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const line = (x0: number, x1: number, y: number, blockId = 0): PlatformInput => ({ x0, x1, y, blockId, charStart: 0, charEnd: 10, kind: "line" });
const VIEW: Rect = { x: 0, y: 0, w: 2000, h: 3000 };
const FLOOR = 2000;
const QUIET = { ...TUNING, bugMax: 0, bugSpawnEvery: 1000, spiderSpawnEvery: 1000 };

/** The wizard on the floor at x; extra lines and solids; nothing spawning by itself. */
const scene = (platforms: PlatformInput[], solids: SolidInput[] = [], x = 1000, tuning = QUIET) => {
  const world = createWorld(level({ platforms: [line(0, 2000, FLOOR, 99), ...platforms], solids, width: 2000, height: 3000 }), tuning, { x, y: FLOOR - 44 });
  step(world, [], FIXED_DT);
  const swarm = createSwarm(tuning);
  return { world, swarm };
};
const hanging = (line: number, ax: number, ay: number, over: Partial<Spider> = {}): Spider => ({
  id: 1, x: ax - SPIDER_W / 2, y: ay + SILK_REST, w: SPIDER_W, h: SPIDER_H, mode: "hang", ax, ay, len: SILK_REST, line, wall: null, dir: 1, vy: 0, ...over,
});
const onWall = (solid: number, side: -1 | 1, x: number, y: number, over: Partial<Spider> = {}): Spider => ({
  id: 1, x, y, w: SPIDER_W, h: SPIDER_H, mode: "wall", ax: 0, ay: 0, len: 0, line: null, wall: { solid, side }, dir: 1, vy: 0, ...over,
});
/** One sim step: the wizard, the bugs (they count the safe spell down), then the spiders. */
const tick = (world: World, swarm: Swarm, hitters: Hitter[] = [], rng = seededRng(1)): SpiderEvent[] => {
  step(world, [], FIXED_DT);
  stepBugs(world, swarm, VIEW, rng, FIXED_DT);
  return stepSpiders(world, swarm, VIEW, rng, FIXED_DT, hitters);
};
const ticks = (world: World, swarm: Swarm, seconds: number) => {
  const out: SpiderEvent[] = [];
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) out.push(...tick(world, swarm));
  return out;
};
const spider = (swarm: Swarm) => swarm.spiders[0] as Spider;

describe("spawning", () => {
  it("removes distant spiders above the scrolled viewport, even at the same horizontal position", () => {
    const { world, swarm } = scene([line(300, 1600, 100, 1)]);
    swarm.spiders.push(hanging(1, 1000, 100));
    const events = stepSpiders(world, swarm, { x: 0, y: 1500, w: 2000, h: 800 }, seededRng(1), FIXED_DT);
    expect(events).toContainEqual({ t: "spiderGone", id: 1, how: "far" });
    expect(swarm.spiders).toEqual([]);
  });

  it("does not count a hole as an intervening line", () => {
    const { world } = scene([line(300, 1600, 1500, 1)]);
    expect(linesBetween(world, 900, 1400, 1600)).toBe(1);
    world.level.addHole(1, [{ x: 880, y: 1490, w: 40, h: 20 }]);
    expect(linesBetween(world, 900, 1400, 1600)).toBe(0);
  });

  it("hanging under lines or on solids' sides, in view near him, never more than spiderMax; the same seed, the same spiders", () => {
    const run = () => {
      const tuning = { ...QUIET, spiderSpawnEvery: 0.2 };
      const platforms = Array.from({ length: 6 }, (_, i) => line(500 + i * 30, 1400, 1500 + i * 60, i + 1));
      const solids: SolidInput[] = [{ x: 1250, y: 1500, w: 120, h: 200, blockId: 0 }];
      const { world, swarm } = scene(platforms, solids, 1000, tuning);
      const rng = seededRng(5);
      const seen = new Set<string>();
      for (let i = 0; i < 1200; i++) {
        step(world, [], FIXED_DT);
        stepBugs(world, swarm, VIEW, rng, FIXED_DT);
        for (const e of stepSpiders(world, swarm, VIEW, rng, FIXED_DT)) if (e.t === "spiderSpawned") seen.add(e.mode);
        expect(swarm.spiders.length).toBeLessThanOrEqual(tuning.spiderMax);
      }
      for (const s of swarm.spiders) {
        if (s.mode === "hang") expect(world.level.platforms[s.line!]!.y).toBe(s.ay);
        if (s.mode === "wall") expect([1250 - SPIDER_W, 1250 + 120]).toContain(s.x);
      }
      expect(swarm.spiders.length).toBe(tuning.spiderMax);
      return { seen: [...seen].sort(), spiders: JSON.stringify(swarm.spiders) };
    };
    const a = run();
    expect(a.seen).toEqual(["hang", "wall"]);
    expect(run()).toEqual(a);
  });
});

describe("silk", () => {
  // His middle at about FLOOR - 22; a line above him, one line between.
  const setup = (ax: number, lineY = FLOOR - 200, between = [FLOOR - 100]) => {
    const { world, swarm } = scene([line(0, 2000, lineY, 1), ...between.map((y, i) => line(1500, 1900, y, 2 + i))]);
    swarm.spiders.push(hanging(1, ax, lineY));
    swarm.safe = 1000; // movement only: a touch would knock him away
    return { world, swarm };
  };

  it("drops to his height when he's beneath, no faster than spiderDropSpeed", () => {
    const { world, swarm } = setup(1009);
    let last = spider(swarm).len;
    for (let i = 0; i < 120; i++) {
      tick(world, swarm);
      expect(spider(swarm).len - last).toBeLessThanOrEqual(TUNING.spiderDropSpeed * FIXED_DT + 1e-9);
      last = spider(swarm).len;
    }
    const s = spider(swarm);
    expect(s.y + s.h / 2).toBeCloseTo(world.wizard.y + world.wizard.h / 2, 0);
    expect(s.x + s.w / 2).toBeCloseTo(s.ax);
  });

  it("climbs back to rest once he's gone, no faster than spiderClimbSpeed", () => {
    const { world, swarm } = setup(1009);
    ticks(world, swarm, 2);
    expect(spider(swarm).len).toBeGreaterThan(100);
    world.wizard.x = 300; // he's gone, along the floor
    // Far along: it crawls after him, but he's no longer beneath it until it gets there.
    let last = spider(swarm).len;
    tick(world, swarm);
    expect(last - spider(swarm).len).toBeLessThanOrEqual(TUNING.spiderClimbSpeed * FIXED_DT + 1e-9);
    last = spider(swarm).len;
    expect(last).toBeLessThan(200);
    world.tuning = { ...world.tuning, spiderChaseLines: -1 }; // stops noticing him at all
    ticks(world, swarm, 5);
    expect(spider(swarm).len).toBe(SILK_REST);
  });

  it("comes after him along its line only within spiderChaseLines lines", () => {
    // Two lines between: noticed (spiderChaseLines 2). Three: not.
    for (const [between, moves] of [
      [[FLOOR - 150, FLOOR - 100], true],
      [[FLOOR - 150, FLOOR - 100, FLOOR - 60], false],
    ] as const) {
      const { world, swarm } = scene([line(0, 2000, FLOOR - 250, 1), ...between.map((y, i) => line(0, 2000, y, 2 + i))]);
      swarm.spiders.push(hanging(1, 700, FLOOR - 250));
      expect(linesBetween(world, 700, FLOOR - 250, FLOOR)).toBe(between.length);
      ticks(world, swarm, 1);
      expect(spider(swarm).ax > 700, `${between.length} lines`).toBe(moves);
      if (!moves) expect(spider(swarm).len).toBe(SILK_REST);
    }
  });

  it("stops at its line's end, and falls when a hole takes the line from under its silk", () => {
    const { world, swarm } = scene([line(0, 800, FLOOR - 150, 1)]);
    swarm.spiders.push(hanging(1, 700, FLOOR - 150));
    ticks(world, swarm, 4);
    expect(spider(swarm).ax).toBe(800);
    expect(spider(swarm).mode).toBe("hang");
    world.level.addHole(1, [{ x: 760, y: FLOOR - 160, w: 60, h: 20 }]);
    tick(world, swarm);
    expect(spider(swarm).mode).toBe("falling");
  });
});

describe("walls", () => {
  const solid: SolidInput = { x: 600, y: FLOOR - 400, w: 100, h: 300, blockId: 0 };

  it("crawls up and down a solid's side, turning at its ends, never leaving the face", () => {
    const { world, swarm } = scene([], [solid], 1500);
    world.tuning = { ...world.tuning, spiderChaseLines: -1 };
    swarm.spiders.push(onWall(0, 1, 700, FLOOR - 300));
    const ys: number[] = [];
    for (let i = 0; i < 60 * 20; i++) {
      tick(world, swarm);
      const s = spider(swarm);
      expect(s.x).toBe(700);
      expect(s.y).toBeGreaterThanOrEqual(solid.y - 1e-9);
      expect(s.y + s.h).toBeLessThanOrEqual(solid.y + solid.h + 1e-9);
      ys.push(s.y);
    }
    expect(Math.min(...ys)).toBeCloseTo(solid.y);
    expect(Math.max(...ys)).toBeCloseTo(solid.y + solid.h - SPIDER_H);
  });

  it("comes toward his height when he's near, and holds at the wall's end", () => {
    const { world, swarm } = scene([], [solid], 760);
    swarm.spiders.push(onWall(0, 1, 700, solid.y));
    ticks(world, swarm, 10);
    expect(spider(swarm).y).toBeCloseTo(solid.y + solid.h - SPIDER_H);
  });

  it("falls when its wall goes", () => {
    const { world, swarm } = scene([], [solid], 1500);
    swarm.spiders.push(onWall(0, -1, 600 - SPIDER_W, FLOOR - 300));
    world.level.addHole(1, [{ x: solid.x - 1, y: solid.y - 1, w: solid.w + 2, h: solid.h + 2 }]);
    tick(world, swarm);
    expect(spider(swarm).mode).toBe("falling");
  });
});

describe("cut silk", () => {
  const throwAt = (r: Rect, speed: number): Hitter => ({ ...r, speed });

  it("a prop thrown through the silk fast enough cuts it: the spider falls, lands on the line below and crawls", () => {
    const { world, swarm } = scene([line(0, 2000, FLOOR - 400, 1), line(100, 900, FLOOR - 200, 2)], [], 1000);
    swarm.spiders.push(hanging(1, 500, FLOOR - 400, { len: 60 }));
    world.tuning = { ...world.tuning, spiderChaseLines: -1 };
    expect(tick(world, swarm, [throwAt({ x: 490, y: FLOOR - 380, w: 20, h: 10 }, TUNING.silkCutSpeed - 1)])).toEqual([]);
    expect(spider(swarm).mode).toBe("hang");
    expect(tick(world, swarm, [throwAt({ x: 490, y: FLOOR - 380, w: 20, h: 10 }, TUNING.silkCutSpeed)])).toEqual([{ t: "silkCut", id: 1 }]);
    expect(spider(swarm).mode).toBe("falling");
    ticks(world, swarm, 2);
    const s = spider(swarm);
    expect(s.mode).toBe("crawl");
    expect(s.line).toBe(2);
    expect(s.y + s.h).toBeCloseTo(FLOOR - 200);
    // It crawls, turning at the line's ends.
    const xs: number[] = [];
    for (let i = 0; i < 60 * 40; i++) {
      tick(world, swarm);
      xs.push(spider(swarm).x);
    }
    expect(Math.min(...xs)).toBeCloseTo(100);
    expect(Math.max(...xs)).toBeCloseTo(900 - SPIDER_W);
  });

  it("a crawling spider walks into a hole's cut and falls off the page, gone", () => {
    const { world, swarm } = scene([line(100, 900, FLOOR - 200, 2)], [], 700);
    world.level.addHole(1, [{ x: 300, y: FLOOR - 210, w: 60, h: 20 }]);
    world.level.addHole(2, [{ x: 300, y: FLOOR - 10, w: 60, h: 20 }]);
    swarm.spiders.push({ ...hanging(1, 0, 0), mode: "crawl", line: 1, x: 250, y: FLOOR - 200 - SPIDER_H, dir: 1 });
    const events = ticks(world, swarm, 6);
    expect(events).toContainEqual({ t: "spiderGone", id: 1, how: "fell" });
    expect(swarm.spiders).toEqual([]);
  });

  it("a prop thrown into its body fast enough squashes it", () => {
    const { world, swarm } = scene([line(0, 2000, FLOOR - 400, 1)], [], 1100);
    world.tuning = { ...world.tuning, spiderChaseLines: -1 };
    swarm.spiders.push(hanging(1, 500, FLOOR - 400));
    const s = spider(swarm);
    expect(tick(world, swarm, [throwAt({ x: s.x, y: s.y, w: 10, h: 10 }, TUNING.squashSpeed)])).toEqual([{ t: "spiderGone", id: 1, how: "squashed" }]);
  });
});

describe("touch", () => {
  it("costs a heart with knockback, and none while he's safe (the bugs' spell, counted once)", () => {
    const { world, swarm } = scene([line(0, 2000, FLOOR - 120, 1)], [], 1000);
    swarm.spiders.push(hanging(1, 1009, FLOOR - 120));
    const events = ticks(world, swarm, 0.5);
    expect(events.filter((e) => e.t === "hurt")).toEqual([{ t: "hurt", hearts: TUNING.hearts - 1 }]);
    expect(swarm.safe).toBeGreaterThan(0);
  });
});
