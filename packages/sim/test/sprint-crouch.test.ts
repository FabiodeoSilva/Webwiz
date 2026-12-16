// B4 (M2 plan; ADR-025, decisions 1 and 4): sprint (Shift), crouch (C) and slide
// (C from a sprint), on the posture and locomotion dimensions.
import { describe, expect, it } from "vitest";
import { FIXED_DT, createWorld, heightOf, step, type Command, type LevelInput, type PlatformInput, type PropSurface, type World } from "../src/index.js";
import { TUNING, level, run, until } from "./support/movement.js";

const line = (x0: number, x1: number, y: number, blockId = 0): PlatformInput => ({ x0, x1, y, blockId, charStart: 0, charEnd: 10, kind: "line" });
const FLOOR = line(0, 2000, 2000);
const standingOn = (input: Parameters<typeof level>[0] = { platforms: [FLOOR] }, x = 100): World => {
  const world = createWorld(level(input), TUNING, { x, y: 2000 - 44 });
  run(world, 0.05);
  expect(world.wizard.contact.kind).toBe("ground");
  return world;
};
const hold = (world: World, commands: Command[], seconds: number) => run(world, seconds, commands);
const feet = (w: World) => w.wizard.y + w.wizard.h;
/** Sprinting right at full speed. */
const sprinting = (world = standingOn()): World => {
  hold(world, [{ t: "sprint", down: true }, { t: "move", x: 1 }], 0.3);
  expect(world.wizard.locomotion).toBe("sprint");
  expect(world.wizard.vx).toBeCloseTo(TUNING.sprintSpeed);
  return world;
};

describe("sprint (Shift)", () => {
  it("holding Shift on the ground: sprint speed, standing; letting go walks again", () => {
    const world = sprinting();
    expect(world.wizard.posture).toBe("stand");
    hold(world, [{ t: "sprint", down: false }], 0.5);
    expect(world.wizard.locomotion).toBe("walk");
    expect(world.wizard.vx).toBeCloseTo(TUNING.runSpeed);
  });

  it("a sprinting jump keeps sprint speed in the air; a walking jump doesn't get it from Shift pressed in the air", () => {
    const fast = sprinting();
    step(fast, [{ t: "jump", down: true }], FIXED_DT);
    expect(fast.wizard.contact.kind).toBe("air");
    expect(fast.wizard.locomotion).toBe("sprint");
    run(fast, 0.2);
    expect(fast.wizard.vx).toBeCloseTo(TUNING.sprintSpeed);

    const slow = standingOn();
    hold(slow, [{ t: "move", x: 1 }], 0.6);
    step(slow, [{ t: "jump", down: true }], FIXED_DT);
    step(slow, [{ t: "sprint", down: true }], FIXED_DT); // Shift only once he's in the air
    run(slow, 0.2);
    expect(slow.wizard.locomotion).toBe("walk");
    expect(slow.wizard.vx).toBeLessThanOrEqual(TUNING.runSpeed + 1e-9);
  });

  it("landing with Shift still held sprints on; released, walks", () => {
    const world = sprinting();
    step(world, [{ t: "jump", down: true }], FIXED_DT);
    until(world, () => world.wizard.contact.kind === "ground", 2);
    step(world, [], FIXED_DT);
    expect(world.wizard.locomotion).toBe("sprint");
  });
});

describe("crouch (C)", () => {
  it("a shorter box with the feet where they were, a slower walk, and standing up again on release", () => {
    const world = standingOn();
    const before = feet(world);
    step(world, [{ t: "low", down: true }], FIXED_DT);
    expect(world.wizard.posture).toBe("crouch");
    expect(world.wizard.h).toBe(heightOf("crouch", TUNING));
    expect(feet(world)).toBeCloseTo(before);
    hold(world, [{ t: "move", x: 1 }], 0.5);
    expect(world.wizard.vx).toBeCloseTo(TUNING.crouchSpeed);
    step(world, [{ t: "low", down: false }], FIXED_DT);
    expect(world.wizard.posture).toBe("stand");
    expect(world.wizard.h).toBe(TUNING.wizardHeight);
    expect(feet(world)).toBeCloseTo(before);
  });

  it("C with Shift from a standstill crouches, not slides: a slide only comes from a sprint", () => {
    const world = standingOn();
    step(world, [{ t: "sprint", down: true }, { t: "low", down: true }], FIXED_DT);
    expect([world.wizard.posture, world.wizard.locomotion]).toEqual(["crouch", "walk"]);
    // Nor from a fast walk without Shift.
    const walking = standingOn();
    hold(walking, [{ t: "move", x: 1 }], 0.6);
    expect(walking.wizard.vx).toBeGreaterThan(TUNING.crouchSpeed);
    step(walking, [{ t: "low", down: true }], FIXED_DT);
    expect([walking.wizard.posture, walking.wizard.locomotion]).toEqual(["crouch", "walk"]);
  });

  it("named case: standing up under a line keeps the crouch until there's headroom", () => {
    // A low line from 300 to 600, 30 px above the floor: under it he fits crouched (26) but not standing (44).
    const world = standingOn({ platforms: [FLOOR, line(300, 600, 1970, 1)] });
    step(world, [{ t: "low", down: true }, { t: "move", x: 1 }], FIXED_DT);
    until(world, () => world.wizard.x > 400, 3);
    step(world, [{ t: "low", down: false }, { t: "move", x: 0 }], FIXED_DT);
    run(world, 0.3);
    expect(world.wizard.posture).toBe("crouch"); // C released, but the line is in the way
    hold(world, [{ t: "move", x: 1 }], 0.2);
    until(world, () => world.wizard.x > 610, 3);
    step(world, [], FIXED_DT);
    expect(world.wizard.posture).toBe("stand");
    expect(feet(world)).toBeCloseTo(2000);
  });

  it("under a solid or a line, a jump from a crouch does nothing (B4-01: one clearance check)", () => {
    const under = (extra: Partial<LevelInput>) => {
      const world = standingOn({ platforms: [FLOOR, ...(extra.platforms ?? [])], solids: extra.solids ?? [] });
      step(world, [{ t: "low", down: true }, { t: "move", x: 1 }], FIXED_DT);
      until(world, () => world.wizard.x > 400, 3);
      step(world, [{ t: "move", x: 0 }], FIXED_DT);
      return world;
    };
    // Each 30 px above the floor, from 300 to 600: room crouched (26), not standing (44).
    const solid = under({ solids: [{ x: 300, y: 1950, w: 300, h: 20, blockId: -1 }] });
    const jumped = step(solid, [{ t: "jump", down: true }], FIXED_DT);
    expect(jumped.some((e) => e.t === "jumped")).toBe(false);
    expect([solid.wizard.contact.kind, solid.wizard.posture]).toEqual(["ground", "crouch"]);
    const lined = under({ platforms: [line(300, 600, 1970, 1)] });
    expect(step(lined, [{ t: "jump", down: true }], FIXED_DT).some((e) => e.t === "jumped")).toBe(false);
    expect([lined.wizard.contact.kind, lined.wizard.posture]).toEqual(["ground", "crouch"]);
  });

  it("named case: crouching on a moving prop rides it, crouched", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 400 - 44 });
    let q: PropSurface = { id: 3, edge: [[80, 400], [160, 400]], dx: 2, dy: 0, vx: 120, vy: 0 };
    const tick = (commands: Command[] = []) => {
      world.surfaces = [q];
      step(world, commands, FIXED_DT);
      q = { ...q, edge: q.edge.map(([x, y]) => [x + q.dx, y] as const) };
    };
    for (let i = 0; i < 5; i++) tick();
    expect(world.wizard.contact).toEqual({ kind: "ground", surface: { kind: "prop", id: 3 } });
    tick([{ t: "low", down: true }]);
    const x0 = world.wizard.x;
    for (let i = 0; i < 10; i++) tick();
    expect(world.wizard.contact).toEqual({ kind: "ground", surface: { kind: "prop", id: 3 } });
    expect(world.wizard.posture).toBe("crouch");
    expect(world.wizard.x).toBeCloseTo(x0 + 20);
    expect(feet(world)).toBeCloseTo(400);
  });

  it("walking off an edge crouched: in the air he stands, feet where they were", () => {
    const world = standingOn({ platforms: [line(0, 200, 2000)] }, 150);
    step(world, [{ t: "low", down: true }, { t: "move", x: 1 }], FIXED_DT);
    until(world, () => world.wizard.contact.kind === "air", 2);
    expect(world.wizard.posture).toBe("stand");
    expect(world.wizard.h).toBe(TUNING.wizardHeight);
  });
});

describe("slide (C while sprinting)", () => {
  it("slides low and fast, ignores steering, and slows to a crouch after about (sprint² − crouch²) / 2·friction", () => {
    const world = sprinting();
    const x0 = world.wizard.x;
    step(world, [{ t: "low", down: true }, { t: "move", x: -1 }], FIXED_DT); // steering against it changes nothing
    expect([world.wizard.posture, world.wizard.locomotion]).toEqual(["crouch", "slide"]);
    expect(world.wizard.h).toBe(heightOf("crouch", TUNING));
    until(world, () => world.wizard.locomotion !== "slide", 2);
    expect(world.wizard.posture).toBe("crouch");
    const distance = world.wizard.x - x0;
    const expected = (TUNING.sprintSpeed ** 2 - TUNING.crouchSpeed ** 2) / (2 * TUNING.slideFriction);
    expect(distance).toBeGreaterThan(expected * 0.9);
    expect(distance).toBeLessThan(expected * 1.1);
  });

  it("releasing C during a slide doesn't end it early; it stands at the end if there's room", () => {
    const world = sprinting();
    step(world, [{ t: "low", down: true }], FIXED_DT);
    step(world, [{ t: "low", down: false }], FIXED_DT);
    expect(world.wizard.locomotion).toBe("slide");
    until(world, () => world.wizard.locomotion !== "slide", 2);
    step(world, [], FIXED_DT);
    expect(world.wizard.posture).toBe("stand");
  });

  it("a jump out of a slide stands up and keeps sprint speed in the air", () => {
    const world = sprinting();
    step(world, [{ t: "low", down: true }], FIXED_DT);
    step(world, [{ t: "jump", down: true }], FIXED_DT);
    expect([world.wizard.contact.kind, world.wizard.posture, world.wizard.locomotion]).toEqual(["air", "stand", "sprint"]);
  });

  it("named case: sliding over a word hole: a narrow one is slid over; a wide one drops him, standing", () => {
    const narrow = standingOn();
    narrow.level.addHole(1, [{ x: 380, y: 1990, w: 8, h: 20 }]);
    sprinting(narrow);
    step(narrow, [{ t: "low", down: true }], FIXED_DT);
    until(narrow, () => narrow.wizard.locomotion !== "slide" || narrow.wizard.contact.kind !== "ground", 2);
    expect(narrow.wizard.contact.kind).toBe("ground");

    const wide = standingOn();
    wide.level.addHole(1, [{ x: 250, y: 1990, w: 300, h: 20 }]);
    sprinting(wide);
    step(wide, [{ t: "low", down: true }], FIXED_DT);
    until(wide, () => wide.wizard.contact.kind !== "ground", 2);
    expect([wide.wizard.contact.kind, wide.wizard.posture]).toEqual(["air", "stand"]);
    expect(wide.wizard.locomotion).toBe("walk"); // a slide doesn't carry into the air
  });

  it("a slide into a wall ends there, crouched", () => {
    const world = standingOn({ platforms: [FLOOR], solids: [{ x: 300, y: 1900, w: 50, h: 100, blockId: -1 }] });
    sprinting(world);
    step(world, [{ t: "low", down: true }], FIXED_DT);
    until(world, () => world.wizard.locomotion !== "slide", 2);
    expect(world.wizard.x + world.wizard.w).toBeCloseTo(300);
    expect(world.wizard.posture).toBe("crouch");
  });
});

describe("the other contacts", () => {
  it("on a wall he walks: a sprinting jump into a wall ends the sprint there", () => {
    const world = sprinting(standingOn({ platforms: [FLOOR], solids: [{ x: 500, y: 0, w: 100, h: 3000, blockId: -1 }] }));
    until(world, () => world.wizard.x + world.wizard.w >= 500 - 1e-6, 2); // runs into it on the ground
    step(world, [{ t: "jump", down: true }], FIXED_DT); // pressed against it, he's on the wall at once
    until(world, () => world.wizard.contact.kind === "wall", 1);
    expect(world.wizard.contact.kind).toBe("wall");
    expect(world.wizard.locomotion).toBe("walk");
  });
});
