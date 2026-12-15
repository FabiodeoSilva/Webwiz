// B3 (M2 plan; ADR-025, decision 3): the double jump, airJumps 1, which content ships
// as the default (checked in apps/extension/test/tuning-defaults.test.ts; sim may
// import content for types only).
import { describe, expect, it } from "vitest";
import { FIXED_DT, createWorld, step, type StepEvent } from "../src/index.js";
import { TUNING, level, run, until } from "./support/movement.js";

const DOUBLE = { ...TUNING, airJumps: 1 };

const jumps = (events: StepEvent[]) => events.filter((e) => e.t === "jumped").length;
const line = (x0: number, x1: number, y: number) => ({ x0, x1, y, blockId: 0, charStart: 0, charEnd: 10, kind: "line" as const });

const standing = () => {
  const world = createWorld(level({ platforms: [line(0, 2000, 2000)] }), DOUBLE, { x: 100, y: 2000 - 44 });
  until(world, () => world.wizard.contact.kind === "ground", 1);
  return world;
};
const press = (world: ReturnType<typeof standing>) => {
  const e = step(world, [{ t: "jump", down: true }], FIXED_DT);
  step(world, [{ t: "jump", down: false }], FIXED_DT);
  return e;
};

describe("double jump (B3)", () => {
  it("a jump, then one more in the air, not a third", () => {
    const world = standing();
    expect(jumps(press(world))).toBe(1);
    run(world, 0.15);
    expect(world.wizard.contact.kind).toBe("air");
    expect(jumps(press(world))).toBe(1); // the double jump
    expect(world.wizard.vy).toBeLessThan(0);
    run(world, 0.1);
    expect(jumps(press(world))).toBe(0); // none left
  });

  it("the second jump goes higher than one jump alone", () => {
    const peak = (double: boolean) => {
      const world = standing();
      step(world, [{ t: "jump", down: true }], FIXED_DT);
      let top = world.wizard.y;
      for (let i = 0; i < 120; i++) {
        step(world, double && i === 15 ? [{ t: "jump", down: false }, { t: "jump", down: true }] : [], FIXED_DT);
        top = Math.min(top, world.wizard.y);
      }
      return 2000 - 44 - top;
    };
    expect(peak(true)).toBeGreaterThan(peak(false) * 1.4);
  });

  it("walking off an edge keeps the air jump: coyote time first, then the air jump", () => {
    const world = createWorld(level({ platforms: [line(0, 300, 2000), line(0, 2000, 2900)] }), DOUBLE, { x: 250, y: 2000 - 44 });
    until(world, () => world.wizard.contact.kind === "ground", 1);
    step(world, [{ t: "move", x: 1 }], FIXED_DT);
    until(world, () => world.wizard.contact.kind === "air", 1);
    step(world, [{ t: "move", x: 0 }], FIXED_DT);
    run(world, 0.3); // past coyote time
    expect(jumps(press(world))).toBe(1);
    expect(jumps(press(world))).toBe(0);
  });

  it("landing gives it back", () => {
    const world = standing();
    press(world);
    run(world, 0.15);
    press(world);
    until(world, () => world.wizard.contact.kind === "ground", 3);
    expect(world.wizard.airJumpsLeft).toBe(1);
  });
});
