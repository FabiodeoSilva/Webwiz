// The named cases from adversarial review R2-05 (ADR-025, decision 4, "Tests"). Three
// need crouch and slide, which arrive with B4; they're listed here as todo until then.
import { describe, expect, it } from "vitest";
import { FIXED_DT, createWorld, step, type PropSurface, type StepEvent } from "../src/index.js";
import { TUNING, level, run, until } from "./support/movement.js";

const BOX = { x: 500, y: 2000, w: 100, h: 1000, blockId: 0 };
/** A tall wall: its left side at x. */
const wall = (x: number, blockId = 0) => ({ x, y: 0, w: 100, h: 3000, blockId });
const jumped = (events: StepEvent[]) => events.filter((e) => e.t === "jumped").length;

describe("review R2-05: the named cases", () => {
  it("jumping right after a wall jump: one action per press; no second kick, an air jump only if one is left", () => {
    for (const airJumps of [0, 1]) {
      const world = createWorld(level({ solids: [wall(500)] }), { ...TUNING, airJumps }, { x: 482, y: 1000 });
      step(world, [{ t: "move", x: 1 }], FIXED_DT);
      until(world, () => world.wizard.contact.kind === "wall", 1);
      expect(jumped(step(world, [{ t: "jump", down: true }], FIXED_DT))).toBe(1); // the wall jump
      expect(world.wizard.wallLock).toBeGreaterThan(0);
      step(world, [{ t: "jump", down: false }], FIXED_DT);
      const again = step(world, [{ t: "jump", down: true }], FIXED_DT); // pressed again at once, inside the lock
      expect(jumped(again)).toBe(airJumps); // the wall jump gave the air jump back; it doesn't kick off the wall again
      expect(world.wizard.contact.kind).toBe("air");
      expect(world.wizard.airJumpsLeft).toBe(0);
    }
  });

  it("a ledge grab while carrying: caught, held and climbed the same; the controller never touches hands", () => {
    const world = createWorld(level({ solids: [BOX] }), TUNING, { x: 482, y: 1900 });
    world.wizard.hands = "carrying";
    until(world, () => world.wizard.contact.kind === "ledge", 1);
    expect(world.wizard.contact).toMatchObject({ kind: "ledge", side: 1, surface: { kind: "solid", id: 0 } });
    run(world, 0.2);
    expect(world.wizard.contact.kind).toBe("ledge");
    run(world, 0.2, [{ t: "jump", down: true }]);
    expect(world.wizard.contact).toEqual({ kind: "ground", surface: { kind: "solid", id: 0 } });
    expect(world.wizard.hands).toBe("carrying");
  });

  it.todo("crouching on a moving prop (B4: crouch)");
  it.todo("standing up under a line: crouch is kept until there's headroom (B4)");
  it.todo("sliding over a word hole's edge (B4: slide)");

  it("a ledge whose element is grabbed away: he falls, with no coyote time to jump on", () => {
    const world = createWorld(level({ solids: [BOX] }), TUNING, { x: 482, y: 1900 });
    until(world, () => world.wizard.contact.kind === "ledge", 1);
    world.level.addHole(1, [{ x: 495, y: 1995, w: 110, h: 1010 }]); // the box is grabbed
    const events = step(world, [{ t: "jump", down: true }], FIXED_DT);
    expect(world.wizard.contact.kind).toBe("air");
    expect(world.wizard.coyote).toBe(0);
    expect(jumped(events)).toBe(0); // the press is only buffered
    run(world, 0.3);
    expect(world.wizard.y).toBeGreaterThan(2000);
  });

  it("reversing during wallLock: the opposite input is ignored until the lock ends, and the left wall isn't caught again", () => {
    const world = createWorld(level({ solids: [wall(500)] }), { ...TUNING, wallJumpLock: 0.2 }, { x: 482, y: 1000 });
    step(world, [{ t: "move", x: 1 }], FIXED_DT);
    until(world, () => world.wizard.contact.kind === "wall", 1);
    step(world, [{ t: "jump", down: true }], FIXED_DT);
    const vx = world.wizard.vx;
    expect(vx).toBeLessThan(0);
    step(world, [{ t: "move", x: 1 }], FIXED_DT); // back toward the wall, at once
    for (let i = 0; i < 6; i++) {
      expect(world.wizard.vx).toBe(vx); // steering ignored
      expect(world.wizard.contact.kind).toBe("air");
      step(world, [], FIXED_DT);
    }
    until(world, () => world.wizard.wallLock === 0, 1);
    step(world, [], FIXED_DT);
    expect(world.wizard.vx).toBeGreaterThan(vx); // steering again, toward the wall
  });

  it("dropping through while standing on a prop: down drops through it, and he doesn't land on it again", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 400 - 44 - 5 });
    const prop: PropSurface = { id: 3, edge: [[80, 400], [160, 400]], dx: 2, dy: 0, vx: 120, vy: 0 };
    let q = prop;
    const tick = (commands: Parameters<typeof step>[1] = []) => {
      world.surfaces = [q];
      step(world, commands, FIXED_DT);
      q = { ...q, edge: q.edge.map(([x, y]) => [x + q.dx, y] as const) };
    };
    for (let i = 0; i < 10; i++) tick();
    expect(world.wizard.contact).toEqual({ kind: "ground", surface: { kind: "prop", id: 3 } });
    tick([{ t: "crouch", down: true }]);
    expect(world.wizard.contact.kind).toBe("air");
    for (let i = 0; i < 20; i++) tick();
    expect(world.wizard.y + world.wizard.h).toBeGreaterThan(400);
    expect(world.wizard.contact).not.toEqual({ kind: "ground", surface: { kind: "prop", id: 3 } });
  });
});
