// The wizard movement controller (extension doc, Section 5.7) and the engine step
// (Section 5.6). Levels are built by hand; time advances in fixed 1/60 s steps.
import type { Tuning } from "@webwiz/content";
import { SPEED_CAP_EM_S } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import {
  groundOf,
  onGround,
  FIXED_DT,
  buildLevel,
  createWorld,
  reanchor,
  step,
  type Command,
  type LevelInput,
  type StepEvent,
  type World,
} from "../src/index.js";

// The tests' own copy of the tuning, so they don't move when S1 retunes content.
const TUNING: Tuning = {
  maxSlopeDeg: 50,
  density: "A",
  wizardWidth: 18,
  wizardHeight: 44,
  walkSpeed: 220,
  runSpeed: 220, // no run-up here; "running up to run speed" sets its own
  runRampTime: 0.4,
  groundAccel: 2400,
  airAccel: 1400,
  groundFriction: 2600,
  gravity: 2200,
  fallGravityMultiplier: 1, // even gravity here; "falling faster than rising" sets its own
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

const line = (x0: number, x1: number, y: number, blockId = 0, charStart = 0, charEnd = 100) =>
  ({ x0, x1, y, blockId, charStart, charEnd, kind: "line" }) as const;

const level = (input: Partial<LevelInput> = {}) =>
  buildLevel({ platforms: [], solids: [], width: 2000, height: 3000, contentEmPx: 14, ...input });

/** Steps the world for `seconds`, sending `commands` on the first step only. */
const run = (world: World, seconds: number, commands: Command[] = []): StepEvent[] => {
  const events: StepEvent[] = [];
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) events.push(...step(world, i === 0 ? commands : [], FIXED_DT));
  return events;
};

const bottom = (w: World) => w.wizard.y + w.wizard.h;
const standingOn = (y: number) => {
  const world = createWorld(level({ platforms: [line(0, 1000, y)] }), TUNING, { x: 100, y: y - 100 });
  run(world, 1);
  return world;
};

describe("landing and standing", () => {
  it("falls onto a platform and stands on it", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 500)] }), TUNING, { x: 100, y: 300 });
    const events = run(world, 1.5);
    expect(bottom(world)).toBe(500);
    expect(onGround(world.wizard)).toBe(true);
    expect(world.wizard.vy).toBe(0);
    expect(events.filter((e) => e.t === "landed")).toHaveLength(1);
  });

  it.each([
    ["a fractional height above the wizard's", 10.7, 44],
    ["a fractional wizard height (the tuning panel)", 171.71, 43.7],
  ])("keeps standing where y − h + h isn't exactly y: %s", (_name, y, h) => {
    const world = createWorld(level({ platforms: [line(0, 1000, y)] }), { ...TUNING, wizardHeight: h }, { x: 100, y: y - h - 20 });
    const events = run(world, 2);
    expect(onGround(world.wizard)).toBe(true);
    expect(groundOf(world.wizard)).toEqual({ kind: "platform", id: 0 });
    expect(events.filter((e) => e.t === "landed")).toHaveLength(1);
  });

  it("stands on the page bottom when there is nothing else", () => {
    const world = createWorld(level({ height: 800 }), TUNING, { x: 100, y: 600 });
    run(world, 1);
    expect(bottom(world)).toBe(800);
    expect(onGround(world.wizard)).toBe(true);
  });

  it("stays inside the page's left and right edges", () => {
    const world = standingOn(500);
    run(world, 3, [{ t: "move", x: -1 }]);
    expect(world.wizard.x).toBe(0);
    run(world, 12, [{ t: "move", x: 1 }]); // off the platform's end, down to the page bottom, on to the page's edge
    expect(world.wizard.x).toBe(2000 - 18);
  });
});

describe("running", () => {
  it("accelerates to run speed and holds it", () => {
    const world = standingOn(500);
    run(world, 0.5, [{ t: "move", x: 1 }]);
    expect(world.wizard.vx).toBe(220);
    expect(world.wizard.facing).toBe(1);
  });

  it("slows to a stop when the key is released", () => {
    const world = standingOn(500);
    run(world, 0.5, [{ t: "move", x: 1 }]);
    run(world, 0.5, [{ t: "move", x: 0 }]);
    expect(world.wizard.vx).toBe(0);
  });

  it("runs up from walk speed to run speed over runRampTime of holding (S1 round 1)", () => {
    const tuning = { ...TUNING, walkSpeed: 220, runSpeed: 286, runRampTime: 0.4 };
    const world = createWorld(level({ platforms: [line(0, 5000, 500)], width: 6000 }), tuning, { x: 100, y: 400 });
    run(world, 1);
    run(world, 0.1, [{ t: "move", x: 1 }]);
    expect(world.wizard.vx).toBeGreaterThan(200);
    expect(world.wizard.vx).toBeLessThan(250); // still near walk speed
    run(world, 0.4);
    expect(world.wizard.vx).toBe(286);
    // Turning round starts the run-up again.
    run(world, 0.25, [{ t: "move", x: -1 }]);
    expect(world.wizard.vx).toBeLessThan(-200);
    expect(world.wizard.vx).toBeGreaterThan(-270); // not back at -286 yet
  });

  it("faces the way it last moved", () => {
    const world = standingOn(500);
    run(world, 0.2, [{ t: "move", x: -1 }]);
    run(world, 0.5, [{ t: "move", x: 0 }]);
    expect(world.wizard.facing).toBe(-1);
  });
});

describe("jumping", () => {
  const apex = (world: World, releaseAfter: number | null) => {
    const start = world.wizard.y;
    let highest = start;
    step(world, [{ t: "jump", down: true }], FIXED_DT);
    for (let t = FIXED_DT; t < 1.2; t += FIXED_DT) {
      const release = releaseAfter !== null && Math.abs(t - releaseAfter) < FIXED_DT / 2;
      step(world, release ? [{ t: "jump", down: false }] : [], FIXED_DT);
      highest = Math.min(highest, world.wizard.y);
    }
    return start - highest;
  };

  it("jumps with jumpSpeed, reaching about v² / 2g", () => {
    const world = standingOn(1000);
    const events = run(world, FIXED_DT, [{ t: "jump", down: true }]);
    expect(events).toContainEqual({ t: "jumped" });
    const height = apex(standingOn(1000), null);
    expect(height).toBeGreaterThan((720 * 720) / (2 * 2200) - 8);
    expect(height).toBeLessThan((720 * 720) / (2 * 2200) + 8);
  });

  it("falls faster than it rises: gravity times fallGravityMultiplier on the way down (S1 round 1)", () => {
    const world = createWorld(level({ height: 1e5 }), { ...TUNING, fallGravityMultiplier: 1.7 }, { x: 100, y: 0 });
    run(world, 0.1);
    expect(world.wizard.vy).toBeCloseTo(2200 * 1.7 * 0.1, 6);
    const up = standingOn(1000);
    step(up, [{ t: "jump", down: true }], FIXED_DT);
    const v0 = up.wizard.vy;
    step(up, [], FIXED_DT);
    expect(up.wizard.vy - v0).toBeCloseTo(2200 * FIXED_DT, 6); // rising: plain gravity
  });

  it("jumps lower when the key is released early (variable jump height)", () => {
    expect(apex(standingOn(1000), 0.08)).toBeLessThan(apex(standingOn(1000), null) * 0.6);
  });

  it("can't jump again in mid-air", () => {
    const world = standingOn(1000);
    run(world, 0.2, [{ t: "jump", down: true }]);
    const events = run(world, 0.1, [{ t: "jump", down: false }]);
    expect(run(world, FIXED_DT, [{ t: "jump", down: true }])).not.toContainEqual({ t: "jumped" });
    expect(events).not.toContainEqual({ t: "jumped" });
  });
});

describe("double jump (airJumps, S1 round 1)", () => {
  const jumpsInAir = (airJumps: number) => {
    const world = createWorld(level({ platforms: [line(0, 1000, 1000)] }), { ...TUNING, airJumps }, { x: 100, y: 900 });
    run(world, 1);
    run(world, 0.2, [{ t: "jump", down: true }]);
    let jumped = 0;
    for (let i = 0; i < 3; i++) {
      run(world, FIXED_DT, [{ t: "jump", down: false }]);
      if (run(world, FIXED_DT, [{ t: "jump", down: true }]).some((e) => e.t === "jumped")) jumped++;
    }
    return { world, jumped };
  };

  it("jumps once more in the air per airJumps, and not without them", () => {
    expect(jumpsInAir(0).jumped).toBe(0);
    expect(jumpsInAir(1).jumped).toBe(1);
    expect(jumpsInAir(2).jumped).toBe(2);
  });

  it("gets its air jumps back on landing", () => {
    const { world } = jumpsInAir(1);
    run(world, 3, [{ t: "jump", down: false }]);
    expect(onGround(world.wizard)).toBe(true);
    run(world, 0.2, [{ t: "jump", down: true }]);
    run(world, FIXED_DT, [{ t: "jump", down: false }]);
    expect(run(world, FIXED_DT, [{ t: "jump", down: true }])).toContainEqual({ t: "jumped" });
  });
});

describe("one-way platforms", () => {
  it("passes through a platform from below and lands on it from above", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 1000), line(0, 1000, 920)] }), TUNING, { x: 100, y: 900 });
    run(world, 1);
    expect(bottom(world)).toBe(1000);
    run(world, 1.2, [{ t: "jump", down: true }]); // rises through the line at 920, falls back onto it
    expect(bottom(world)).toBe(920);
  });

  it("only catches the wizard when its feet overlap the platform", () => {
    const world = createWorld(level({ platforms: [line(500, 700, 1000)], height: 1500 }), TUNING, { x: 100, y: 900 });
    run(world, 1);
    expect(bottom(world)).toBe(1500);
  });
});

describe("coyote time and jump buffering", () => {
  it("still jumps just after running off a ledge", () => {
    const world = createWorld(level({ platforms: [line(0, 200, 1000)], height: 2000 }), TUNING, { x: 150, y: 950 });
    run(world, 0.5);
    let leftAt = -1;
    for (let i = 0; i < 120 && leftAt < 0; i++) {
      step(world, i === 0 ? [{ t: "move", x: 1 }] : [], FIXED_DT);
      if (!onGround(world.wizard)) leftAt = i;
    }
    run(world, 0.05); // within coyote time
    expect(run(world, FIXED_DT, [{ t: "jump", down: true }])).toContainEqual({ t: "jumped" });
  });

  it("doesn't jump once coyote time has passed", () => {
    const world = createWorld(level({ platforms: [line(0, 200, 1000)], height: 2000 }), TUNING, { x: 150, y: 950 });
    run(world, 0.5);
    for (let i = 0; i < 120 && onGround(world.wizard); i++) step(world, i === 0 ? [{ t: "move", x: 1 }] : [], FIXED_DT);
    run(world, 0.2);
    expect(run(world, FIXED_DT, [{ t: "jump", down: true }])).not.toContainEqual({ t: "jumped" });
  });

  it("remembers a jump pressed just before landing", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 1000)] }), TUNING, { x: 100, y: 700 });
    for (let i = 0; i < 200 && bottom(world) < 1000 - 12; i++) step(world, [], FIXED_DT); // a frame or so above the platform
    const events = run(world, 0.1, [{ t: "jump", down: true }]);
    expect(events).toContainEqual({ t: "jumped" });
  });

  it("forgets a jump pressed too long before landing", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 1000)] }), TUNING, { x: 100, y: 100 });
    step(world, [{ t: "jump", down: true }], FIXED_DT); // pressed high in the air
    const events = run(world, 1.5, [{ t: "jump", down: false }]);
    expect(events).not.toContainEqual({ t: "jumped" });
    expect(onGround(world.wizard)).toBe(true);
  });
});

describe("dropping through", () => {
  it("jumps when jump is pressed with down held: down only drops (ADR-024, decision 1)", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 1000), line(0, 1000, 976)] }), TUNING, { x: 100, y: 900 });
    run(world, 1);
    expect(bottom(world)).toBe(976);
    run(world, 1, [{ t: "crouch", down: true }]);
    expect(bottom(world)).toBe(1000); // the press dropped through
    const events = run(world, FIXED_DT, [{ t: "jump", down: true }]);
    expect(events).toContainEqual({ t: "jumped" });
  });

  it("can land on the same line again once below it", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 1000), line(0, 1000, 976)] }), TUNING, { x: 100, y: 900 });
    run(world, 1);
    run(world, 1, [{ t: "crouch", down: true }]);
    expect(bottom(world)).toBe(1000);
    run(world, 1.5, [{ t: "crouch", down: false }]);
    run(world, 1.5, [{ t: "jump", down: true }]); // up through 976 again, and back down onto it
    expect(bottom(world)).toBe(976);
  });

  it("drops through a line with down alone, and only once per press (S1 round 1)", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 1000), line(0, 1000, 976), line(0, 1000, 952)] }), TUNING, { x: 100, y: 850 });
    run(world, 1);
    expect(bottom(world)).toBe(952);
    run(world, 1, [{ t: "crouch", down: true }]);
    expect(bottom(world)).toBe(976); // still held: it stays on the next line
    run(world, FIXED_DT, [{ t: "crouch", down: false }]);
    run(world, 1, [{ t: "crouch", down: true }]);
    expect(bottom(world)).toBe(1000);
  });

  it("can't drop through the page bottom or a solid", () => {
    const world = createWorld(level({ height: 800 }), TUNING, { x: 100, y: 700 });
    run(world, 1);
    run(world, 1, [{ t: "crouch", down: true }]);
    expect(bottom(world)).toBe(800);
    run(world, FIXED_DT, [{ t: "crouch", down: false }]);
    run(world, 1, [{ t: "crouch", down: true }]);
    expect(bottom(world)).toBe(800);
  });
});

describe("solids", () => {
  const box = { x: 300, y: 900, w: 100, h: 100, blockId: 9 };

  it("stops at a solid's side", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 1000)], solids: [box] }), TUNING, { x: 100, y: 950 });
    run(world, 2, [{ t: "move", x: 1 }]);
    expect(world.wizard.x + world.wizard.w).toBe(300);
  });

  it("can be stood on", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 1000)], solids: [box] }), TUNING, { x: 340, y: 700 });
    run(world, 1);
    expect(bottom(world)).toBe(900);
    expect(onGround(world.wizard)).toBe(true);
  });

  it("blocks a jump from below", () => {
    const ceiling = { x: 0, y: 900, w: 1000, h: 20, blockId: 9 };
    const world = createWorld(level({ platforms: [line(0, 1000, 1000)], solids: [ceiling] }), TUNING, { x: 100, y: 950 });
    run(world, 0.5);
    let highest = world.wizard.y;
    step(world, [{ t: "jump", down: true }], FIXED_DT);
    for (let i = 0; i < 60; i++) {
      step(world, [], FIXED_DT);
      highest = Math.min(highest, world.wizard.y);
    }
    expect(highest).toBe(920);
  });
});

describe("preset C: fall-through at speed", () => {
  const lines = Array.from({ length: 40 }, (_, i) => line(0, 1000, 600 + i * 24, i));

  it("a long fall passes through every line while fast", () => {
    const world = createWorld(level({ platforms: lines }), { ...TUNING, density: "C", fallThroughSpeed: 400 }, { x: 100, y: 0 });
    run(world, 3);
    expect(bottom(world)).toBe(3000); // never slowed below the threshold, so the page bottom caught it
  });

  it("a short drop lands on the next line, being slow", () => {
    const world = createWorld(level({ platforms: lines }), { ...TUNING, density: "C", fallThroughSpeed: 400 }, { x: 100, y: 600 - 44 - 1 });
    run(world, 0.5);
    expect(bottom(world)).toBe(600);
    run(world, 0.5, [{ t: "crouch", down: true }]);
    expect(bottom(world)).toBe(624);
  });

  it("presets A and B catch the long fall on the first line", () => {
    for (const density of ["A", "B"] as const) {
      const world = createWorld(level({ platforms: lines }), { ...TUNING, density, fallThroughSpeed: 400 }, { x: 100, y: 0 });
      run(world, 3);
      expect(bottom(world)).toBe(600);
    }
  });
});

describe("speed cap (ADR-001 ruling)", () => {
  it("never exceeds 511 em/s, whatever the tuning", () => {
    const contentEmPx = 2;
    const world = createWorld(level({ contentEmPx, height: 1e6 }), { ...TUNING, gravity: 1e6, maxFallSpeed: 1e9, runSpeed: 1e9, groundAccel: 1e9, airAccel: 1e9 }, { x: 100, y: 0 });
    const cap = SPEED_CAP_EM_S * contentEmPx;
    for (let i = 0; i < 120; i++) {
      step(world, i === 0 ? [{ t: "move", x: 1 }] : [], FIXED_DT);
      expect(Math.abs(world.wizard.vx)).toBeLessThanOrEqual(cap);
      expect(Math.abs(world.wizard.vy)).toBeLessThanOrEqual(cap);
    }
  });
});

describe("determinism (Section 5.6)", () => {
  it("produces identical state and events from the same level and commands", () => {
    const script: [number, Command[]][] = [
      [0, [{ t: "move", x: 1 }]],
      [20, [{ t: "jump", down: true }]],
      [35, [{ t: "jump", down: false }]],
      [60, [{ t: "move", x: -1 }]],
      [90, [{ t: "crouch", down: true }, { t: "jump", down: true }]],
    ];
    const play = () => {
      const world = createWorld(level({ platforms: [line(0, 2000, 1000), line(0, 2000, 960), line(300, 900, 860)] }), TUNING, { x: 100, y: 700 });
      const events: StepEvent[] = [];
      for (let i = 0; i < 240; i++) events.push(...step(world, script.find(([at]) => at === i)?.[1] ?? [], FIXED_DT));
      return JSON.stringify({ wizard: world.wizard, events });
    };
    expect(play()).toBe(play());
  });
});

describe("ground anchor and rescans (Section 5.7)", () => {
  it("records which characters the wizard stands on", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 500, 7, 200, 300)] }), TUNING, { x: 491, y: 400 });
    run(world, 1);
    // Centre x = 500 of a 0–1000 line covering characters 200–300.
    expect(world.wizard.anchor).toEqual({ blockId: 7, charOffset: 250 });
  });

  it("re-places the wizard on the same characters after the layout changes", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 500, 7, 200, 300)] }), TUNING, { x: 491, y: 400 });
    run(world, 1);
    // A narrower window: block 7 now wraps onto two lines, and character 250 is on the second.
    const rescanned = level({ platforms: [line(0, 600, 700, 7, 200, 260), line(0, 400, 724, 7, 260, 300)] });
    reanchor(world, rescanned);
    expect(bottom(world)).toBe(700);
    expect(world.wizard.x + world.wizard.w / 2).toBe(500); // 250 of 200–260 across 0–600
    expect(onGround(world.wizard)).toBe(true);
    expect(world.level).toBe(rescanned);
  });

  it("keeps the wizard's position and lets it fall when the block is gone", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 500, 7)] }), TUNING, { x: 491, y: 400 });
    run(world, 1);
    reanchor(world, level({ platforms: [line(0, 1000, 900, 8)] }));
    expect(onGround(world.wizard)).toBe(false);
    run(world, 1);
    expect(bottom(world)).toBe(900);
  });
});

describe("spatial index (Section 5.5)", () => {
  it("returns exactly the platforms and solids that overlap a query, like a brute-force scan", () => {
    const platforms = Array.from({ length: 300 }, (_, i) => line((i * 37) % 1800, ((i * 37) % 1800) + 50 + (i % 7) * 40, (i * 53) % 2900, i));
    const solids = Array.from({ length: 40 }, (_, i) => ({ x: (i * 97) % 1800, y: (i * 211) % 2800, w: 60 + i, h: 40 + i, blockId: 1000 + i }));
    const lvl = level({ platforms, solids });
    for (const [x0, y0, x1, y1] of [[0, 0, 100, 100], [500, 500, 900, 1300], [1700, 2700, 2000, 3000], [0, 0, 2000, 3000]] as const) {
      const p = lvl.platformsIn(x0, y0, x1, y1).map((q) => q.id).sort((a, b) => a - b);
      const s = lvl.solidsIn(x0, y0, x1, y1).map((q) => q.id).sort((a, b) => a - b);
      expect(p).toEqual(lvl.platforms.filter((q) => q.x1 >= x0 && q.x0 <= x1 && q.y >= y0 && q.y <= y1).map((q) => q.id));
      expect(s).toEqual(lvl.solids.filter((q) => q.x + q.w >= x0 && q.x <= x1 && q.y + q.h >= y0 && q.y <= y1).map((q) => q.id));
    }
  });
});

describe("a level that grows as the scan goes (ruling 3 on the week 2 report)", () => {
  const base = { solids: [], width: 2000, height: 3000, contentEmPx: 16 };
  const plat = (y: number, blockId: number) => ({ x0: 100, x1: 900, y, blockId, charStart: 0, charEnd: 50, kind: "line" as const });

  it("adds platforms with new ids, found by the grid like the first ones", () => {
    const level = buildLevel({ ...base, platforms: [plat(500, 0)] });
    level.addPlatforms([plat(1200, 1), plat(2600, 2)]);
    expect(level.platforms.map((p) => [p.id, p.y])).toEqual([[0, 500], [1, 1200], [2, 2600]]);
    expect(level.platformsIn(0, 1100, 2000, 1300).map((p) => p.id)).toEqual([1]);
    expect(level.platformsIn(0, 0, 2000, 3000).map((p) => p.id)).toEqual([0, 1, 2]);
  });

  it("lets a falling wizard land on a platform added after it started", () => {
    const level = buildLevel({ ...base, platforms: [] });
    const world = createWorld(level, TUNING, { x: 400, y: 100 });
    level.addPlatforms([plat(400, 0)]);
    for (let i = 0; i < 60 && !onGround(world.wizard); i++) step(world, [], FIXED_DT);
    expect(groundOf(world.wizard)).toEqual({ kind: "platform", id: 0 });
    expect(world.wizard.y + world.wizard.h).toBeCloseTo(400, 6);
  });
});
