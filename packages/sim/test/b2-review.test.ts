// The architect's rulings on the B1/B2 adversarial review (PR #135): B2-01, B2-02,
// B2-04 and B2-05, as tests (ADR-025, decision 4).
import { describe, expect, it } from "vitest";
import { FIXED_DT, buildLevel, createWorld, reanchor, step, type LevelInput, type PlatformInput, type StepEvent, type World } from "../src/index.js";
import { TUNING, level, run, until } from "./support/movement.js";

const jumped = (events: StepEvent[]) => events.filter((e) => e.t === "jumped").length;
const NO_BUFFER = { ...TUNING, jumpBuffer: 0 };
/** A box on the floor, its top-left corner at (500, 2000); its element is source 7. */
const BOX = { x: 500, y: 2000, w: 100, h: 1000, blockId: -1, source: 7 };
const hangingFrom = (input: Partial<LevelInput>, x: number, tuning = TUNING): World => {
  const world = createWorld(level(input), tuning, { x, y: 1900 });
  until(world, () => world.wizard.contact.kind === "ledge", 1);
  expect(world.wizard.contact.kind).toBe("ledge");
  return world;
};
const press = (world: World) => step(world, [{ t: "jump", down: true }], FIXED_DT);

describe("B2-01: a fresh jump press always counts, even with jumpBuffer 0", () => {
  it("ground jump", () => {
    const world = createWorld(level({ platforms: [{ x0: 0, x1: 1000, y: 500, blockId: 0, charStart: 0, charEnd: 10, kind: "line" }] }), NO_BUFFER, { x: 100, y: 456 });
    run(world, 0.1);
    expect(world.wizard.contact.kind).toBe("ground");
    expect(jumped(press(world))).toBe(1);
    expect(world.wizard.vy).toBeLessThan(0);
  });

  it("wall jump", () => {
    const world = createWorld(level({ solids: [{ x: 500, y: 0, w: 100, h: 3000, blockId: -1 }] }), NO_BUFFER, { x: 482, y: 1000 });
    step(world, [{ t: "move", x: 1 }], FIXED_DT);
    until(world, () => world.wizard.contact.kind === "wall", 1);
    expect(jumped(press(world))).toBe(1);
    expect(world.wizard.vx).toBeLessThan(0); // kicked away from the wall
    expect(world.wizard.wallLock).toBeGreaterThan(0);
  });

  it("air jump", () => {
    const world = createWorld(level(), { ...NO_BUFFER, airJumps: 1 }, { x: 100, y: 100 });
    run(world, 0.2);
    expect(world.wizard.contact.kind).toBe("air");
    expect(jumped(press(world))).toBe(1);
    expect(world.wizard.airJumpsLeft).toBe(0);
  });

  it("climb", () => {
    const world = hangingFrom({ solids: [BOX] }, 482, NO_BUFFER);
    const events = press(world);
    expect(events).toContainEqual({ t: "landed" });
    expect(world.wizard.contact).toEqual({ kind: "ground", surface: { kind: "solid", id: 0 } });
  });

  it("the buffer still extends a press made just before landing", () => {
    const world = createWorld(level({ platforms: [{ x0: 0, x1: 1000, y: 500, blockId: 0, charStart: 0, charEnd: 10, kind: "line" }] }), TUNING, { x: 100, y: 450 });
    expect(jumped(press(world))).toBe(0); // still in the air, no air jump: buffered
    expect(jumped(run(world, 0.1))).toBe(1); // jumped on landing
  });
});

describe("B2-02: pressing away from a ledge doesn't catch it", () => {
  const fall = (x: -1 | 0 | 1) => {
    // Straight down whatever is pressed (no air steering): only the press matters.
    const world = createWorld(level({ solids: [BOX] }), { ...TUNING, airAccel: 0 }, { x: 482, y: 1900 }); // the corner on his right
    world.held.x = x;
    until(world, () => world.wizard.contact.kind === "ledge", 0.5);
    return world;
  };

  it("pressing toward it, or neither way, catches", () => {
    expect(fall(1).wizard.contact).toMatchObject({ kind: "ledge", side: 1 });
    expect(fall(0).wizard.contact).toMatchObject({ kind: "ledge", side: 1 });
  });

  it("pressing away falls past it", () => {
    const world = fall(-1);
    expect(world.wizard.contact.kind).not.toBe("ledge");
    expect(world.wizard.y).toBeGreaterThan(2000);
  });

  it("down still skips it", () => {
    const world = createWorld(level({ solids: [BOX] }), TUNING, { x: 482, y: 1900 });
    world.held.crouch = true;
    run(world, 0.4);
    expect(world.wizard.contact.kind).not.toBe("ledge");
  });
});

describe("B2-04: word holes", () => {
  const line = (): PlatformInput => ({ x0: 300, x1: 800, y: 2000, blockId: 3, charStart: 0, charEnd: 50, kind: "line" });

  it("a hole narrower than he is has no ledge (ADR-023: walked over, or fallen through)", () => {
    const l = level({ platforms: [line()] });
    l.addHole(1, [{ x: 440, y: 1990, w: 14, h: 20 }]);
    for (const x of [425, 436, 441]) {
      const world = createWorld(l, TUNING, { x, y: 1900 });
      run(world, 1);
      expect(world.wizard.contact.kind).not.toBe("ledge");
    }
  });

  it("a hole wider than he is: both cut ends catch, and the catch climbs back onto that side", () => {
    const l = level({ platforms: [line()] });
    l.addHole(1, [{ x: 400, y: 1990, w: 60, h: 20 }]);
    const right = createWorld(l, TUNING, { x: 441, y: 1900 });
    until(right, () => right.wizard.contact.kind === "ledge", 1);
    expect(right.wizard.contact).toMatchObject({ kind: "ledge", side: 1, corner: { x: 460, y: 2000 } });
    press(right);
    expect(right.wizard.contact.kind).toBe("ground");
    expect(right.wizard.x).toBeGreaterThanOrEqual(460 - 9); // on the right piece
    const other = createWorld(l, TUNING, { x: 401, y: 1900 });
    until(other, () => other.wizard.contact.kind === "ledge", 1);
    expect(other.wizard.contact).toMatchObject({ kind: "ledge", side: -1, corner: { x: 400, y: 2000 } });
  });
});

describe("B2-05: a ledge is its source element and edge, not its coordinates", () => {
  const input = (solids: LevelInput["solids"], platforms: LevelInput["platforms"] = []): LevelInput => ({ platforms, solids, width: 2000, height: 3000, contentEmPx: 14 });

  it("removal: the element is gone from the rescanned level, he falls", () => {
    const world = hangingFrom({ solids: [BOX] }, 482);
    reanchor(world, buildLevel(input([])));
    expect(world.wizard.contact.kind).toBe("air");
  });

  it("replacement at the same coordinates by another element: he falls", () => {
    const world = hangingFrom({ solids: [BOX] }, 482);
    reanchor(world, buildLevel(input([{ ...BOX, source: 8 }])));
    expect(world.wizard.contact.kind).toBe("air");
    run(world, 0.3);
    expect(world.wizard.y).toBeGreaterThan(2000);
  });

  it("reflow of the same element: he follows it, hanging", () => {
    const world = hangingFrom({ solids: [BOX] }, 482);
    reanchor(world, buildLevel(input([{ x: 640, y: 2200, w: 100, h: 800, blockId: -1, source: 7 }])));
    expect(world.wizard.contact).toMatchObject({ kind: "ledge", side: 1, edge: { source: 7 }, corner: { x: 640, y: 2200 } });
    expect(world.wizard.x).toBe(640 - 18);
    expect(world.wizard.y).toBe(2200);
    run(world, 0.3);
    expect(world.wizard.contact.kind).toBe("ledge");
  });

  it("reflow of a text line: he follows the same character's end", () => {
    const line = (x0: number, y: number): PlatformInput => ({ x0, x1: x0 + 300, y, blockId: 4, charStart: 0, charEnd: 30, kind: "line" });
    const world = hangingFrom({ platforms: [line(500, 2000)] }, 482);
    expect(world.wizard.contact).toMatchObject({ kind: "ledge", edge: { block: 4, char: 0 } });
    reanchor(world, buildLevel(input([], [line(560, 2100)])));
    expect(world.wizard.contact).toMatchObject({ kind: "ledge", corner: { x: 560, y: 2100 } });
    // Another block's line in the same place isn't his ledge.
    reanchor(world, buildLevel(input([], [{ ...line(560, 2100), blockId: 5 }])));
    expect(world.wizard.contact.kind).toBe("air");
  });

  it("extraction of the held surface (a grab's hole): he falls", () => {
    const world = hangingFrom({ solids: [BOX] }, 482);
    world.level.addHole(1, [{ x: 495, y: 1995, w: 110, h: 1010 }]);
    step(world, [], FIXED_DT);
    expect(world.wizard.contact.kind).toBe("air");
  });
});
