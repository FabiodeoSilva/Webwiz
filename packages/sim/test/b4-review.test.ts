// The B1–B4 adversarial review (277e4b8), B4-01 and B4-02: one clearance check for
// every growth of the wizard's body, and a refused ground jump does nothing. The
// structural invariant (no solid, no line's underside in his box) runs after every
// step of every sim test (test/support/setup.ts); these are the named cases, then
// 1,000 seeded random movement sequences.
import { describe, expect, it } from "vitest";
import { FIXED_DT, createWorld, step, type Command, type LevelInput, type PlatformInput, type SolidInput, type StepEvent, type World } from "../src/index.js";
import { TUNING, level, run, until } from "./support/movement.js";

const line = (x0: number, x1: number, y: number, blockId = 0): PlatformInput => ({ x0, x1, y, blockId, charStart: 0, charEnd: 10, kind: "line" });
const box = (x: number, y: number, w: number, h: number): SolidInput => ({ x, y, w, h, blockId: -1 });
const FLOOR = line(0, 2000, 2000);
const jumped = (events: StepEvent[]) => events.some((e) => e.t === "jumped");
const at = (input: Partial<LevelInput>, x: number, feet: number, airJumps = 0, gravity = TUNING.gravity): World => {
  const world = createWorld(level(input), { ...TUNING, airJumps, gravity }, { x, y: feet - 44 });
  run(world, 0.05);
  expect(world.wizard.contact.kind).toBe("ground");
  return world;
};
/** Crouch-walks right until x passes `to`. */
const crouchWalk = (world: World, to: number) => {
  step(world, [{ t: "low", down: true }, { t: "move", x: 1 }], FIXED_DT);
  until(world, () => world.wizard.x > to, 4);
};

describe("B4-01: a jump from a crouch with no room does nothing", () => {
  it("named case: crouched under a ceiling, a jump press neither jumps nor air-jumps, even with an air jump left", () => {
    // A ceiling 30 px above the floor: room crouched (26), not standing (44).
    const world = at({ platforms: [FLOOR], solids: [box(300, 1950, 300, 20)] }, 100, 2000, 1);
    crouchWalk(world, 400);
    step(world, [{ t: "move", x: 0 }], FIXED_DT);
    for (let i = 0; i < 3; i++) {
      expect(jumped(step(world, [{ t: "jump", down: true }], FIXED_DT))).toBe(false);
      step(world, [{ t: "jump", down: false }], FIXED_DT);
    }
    expect([world.wizard.contact.kind, world.wizard.posture, world.wizard.airJumpsLeft]).toEqual(["ground", "crouch", 1]);
  });

  it("named case: a climb with a ceiling above the ledge: never caught; a ceiling added while hanging lets him go, never climbs", () => {
    // A block's top-left corner at (500, 1000); a ceiling over where he'd stand, 20 px up.
    const ceiling = box(505, 960, 255, 20);
    const capped = createWorld(level({ platforms: [FLOOR], solids: [box(500, 1000, 200, 100), ceiling] }), TUNING, { x: 482, y: 940 - 44 });
    until(capped, () => capped.wizard.contact.kind !== "air", 1);
    expect(capped.wizard.contact.kind).not.toBe("ledge"); // the catch checks the same clearance (ADR-025)
    // Caught first, then the rest of the page's scan adds the ceiling (ADR-024, decision 6).
    const world = createWorld(level({ platforms: [FLOOR], solids: [box(500, 1000, 200, 100)] }), TUNING, { x: 482, y: 940 - 44 });
    until(world, () => world.wizard.contact.kind === "ledge", 1);
    expect(world.wizard.contact.kind).toBe("ledge");
    world.level.addSolids([ceiling]);
    // The corner stops being a ledge (no room on top), so the press doesn't climb into the ceiling: he lets go.
    expect(jumped(step(world, [{ t: "jump", down: true }], FIXED_DT))).toBe(false);
    expect(world.wizard.contact.kind).toBe("air");
    until(world, () => world.wizard.contact.kind === "ground", 2);
    expect(world.wizard.y + world.wizard.h).toBeCloseTo(2000);
  });
});

describe("B4-02: leaving the ground crouched", () => {
  // A ledge of floor ending at 400, a ceiling over it and past its end, 30 px up.
  const shelf = (airJumps = 0, gravity?: number) => at({ platforms: [line(0, 400, 1000), FLOOR], solids: [box(200, 950, 500, 20)] }, 100, 1000, airJumps, gravity);

  it("named case: crouch-walking off a platform under a ceiling falls crouched, then stands once clear", () => {
    const world = shelf();
    crouchWalk(world, 390);
    until(world, () => world.wizard.contact.kind === "air", 1);
    expect([world.wizard.contact.kind, world.wizard.posture]).toEqual(["air", "crouch"]);
    until(world, () => world.wizard.posture === "stand", 1);
    expect(world.wizard.y).toBeGreaterThanOrEqual(970); // his standing top is below the ceiling
    until(world, () => world.wizard.contact.kind === "ground", 2);
    expect(world.wizard.y + world.wizard.h).toBeCloseTo(2000);
  });

  it("named case: the same with a double jump pressed under the ceiling: no jump of either kind", () => {
    // Low gravity: still under the ceiling once coyote time is over, so the press is an air jump's.
    const world = shelf(1, 200);
    crouchWalk(world, 390);
    until(world, () => world.wizard.contact.kind === "air", 1);
    const events: StepEvent[] = [];
    let presses = 0;
    for (; presses < 40 && world.wizard.posture === "crouch"; presses++) {
      events.push(...step(world, [{ t: "jump", down: true }], FIXED_DT), ...step(world, [{ t: "jump", down: false }], FIXED_DT));
    }
    expect(presses).toBeGreaterThan(Math.ceil(TUNING.coyoteTime / FIXED_DT / 2)); // presses past coyote time
    expect(jumped(events)).toBe(false);
    expect(world.wizard.airJumpsLeft).toBe(1);
  });

  it("named case: a slide ending under a line stays crouched; a jump there does nothing", () => {
    const world = at({ platforms: [FLOOR, line(250, 1200, 1970, 1)] }, 100, 2000);
    step(world, [{ t: "sprint", down: true }, { t: "move", x: 1 }], FIXED_DT);
    run(world, 0.25);
    step(world, [{ t: "low", down: true }], FIXED_DT);
    expect(world.wizard.locomotion).toBe("slide");
    step(world, [{ t: "low", down: false }, { t: "sprint", down: false }, { t: "move", x: 0 }], FIXED_DT);
    until(world, () => world.wizard.locomotion !== "slide", 3);
    expect(world.wizard.x).toBeGreaterThan(260);
    expect(world.wizard.x).toBeLessThan(1180);
    expect(world.wizard.posture).toBe("crouch");
    expect(jumped(step(world, [{ t: "jump", down: true }], FIXED_DT))).toBe(false);
    expect(world.wizard.posture).toBe("crouch");
  });
});

/** A small deterministic generator (mulberry32) for the seeded sequences. */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe("seeded random movement: the invariant holds every step (1,000 seeds)", () => {
  it("crowded low ceilings, lines and boxes; every key at random", () => {
    for (let seed = 1; seed <= 1000; seed++) {
      const r = rng(seed);
      const platforms: PlatformInput[] = [FLOOR];
      const solids: SolidInput[] = [];
      for (let i = 0; i < 12; i++) {
        const x = Math.floor(r() * 700);
        const y = 1700 + Math.floor(r() * 290);
        if (r() < 0.5) platforms.push(line(x, x + 40 + Math.floor(r() * 300), y, i + 1));
        else solids.push(box(x, y, 10 + Math.floor(r() * 200), 5 + Math.floor(r() * 40)));
      }
      const world = createWorld(level({ platforms, solids, width: 800, height: 2000 }), { ...TUNING, airJumps: Math.floor(r() * 2), ledgeReach: 10 }, { x: 20 + r() * 700, y: 1500 });
      const keys = ["jump", "low", "sprint", "crouch"] as const;
      for (let i = 0; i < 360; i++) {
        const commands: Command[] = [];
        if (r() < 0.15) commands.push({ t: "move", x: ([-1, 0, 1] as const)[Math.floor(r() * 3)] as -1 | 0 | 1 });
        if (r() < 0.25) commands.push({ t: keys[Math.floor(r() * keys.length)] as (typeof keys)[number], down: r() < 0.5 });
        try {
          step(world, commands, FIXED_DT); // the invariant is checked inside (setup.ts)
        } catch (e) {
          throw new Error(`seed ${seed}, step ${i}: ${(e as Error).message}`);
        }
      }
    }
  }, 120_000);
});
