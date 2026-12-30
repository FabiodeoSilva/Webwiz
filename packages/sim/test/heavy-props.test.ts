// ADR-029 point 10: heavy props. Carrying: held mass is a controller input; up to pushMassKg
// nothing changes, then run speed and jump height fall linearly to their floors at the carry
// limit (strainFactor × pushMassKg) and no lower. His load on a support is he and what he holds.
import { describe, expect, it } from "vitest";
import type { JayMatter } from "@webwiz/content";
import { FIXED_DT, carryFactors, createWorld, loadOf, step, type World } from "../src/index.js";
import { TUNING, level, run } from "./support/movement.js";

const MATTER: JayMatter = { jayMassKg: 70, pushMassKg: 32, strainFactor: 3, supportSpeed: 30, hitImpulse: 200, carryRunFloor: 0.6, carryJumpFloor: 0.75 };
const FLOOR = 1000;
const scene = (heldKg: number): World => {
  const world = createWorld(level({ width: 4000, height: FLOOR + 100, solids: [{ x: 0, y: FLOOR, w: 4000, h: 40, blockId: -1 }] }), TUNING, { x: 100, y: FLOOR - TUNING.wizardHeight });
  world.matter = MATTER;
  world.heldKg = heldKg;
  run(world, 0.2); // he lands on the stone floor
  return world;
};
/** His top speed running right for 2 s, px/s. */
const topSpeed = (heldKg: number) => {
  const w = scene(heldKg);
  run(w, 2, [{ t: "move", x: 1 }]);
  return Math.abs(w.wizard.vx);
};
/** How high a held jump rises, px. */
const rise = (heldKg: number) => {
  const w = scene(heldKg);
  const y0 = w.wizard.y;
  let top = y0;
  step(w, [{ t: "jump", down: true }], FIXED_DT);
  for (let i = 0; i < 120; i++) { step(w, [], FIXED_DT); top = Math.min(top, w.wizard.y); }
  return y0 - top;
};
/** A full trace: x, y, vx, vy each step, running and jumping. */
const trace = (heldKg: number) => {
  const w = scene(heldKg);
  const out: number[] = [];
  for (let i = 0; i < 180; i++) {
    step(w, i === 0 ? [{ t: "move", x: 1 }] : i === 60 ? [{ t: "jump", down: true }] : i === 75 ? [{ t: "jump", down: false }] : [], FIXED_DT);
    out.push(w.wizard.x, w.wizard.y, w.wizard.vx, w.wizard.vy);
  }
  return out;
};

describe("heavy props: carrying (ADR-029 point 10)", () => {
  it("a held 96 kg prop slows him to the floors: run 60 %, jump 75 % of its height", () => {
    expect(topSpeed(96)).toBeCloseTo(0.6 * topSpeed(0), 0);
    expect(rise(96) / rise(0)).toBeGreaterThan(0.72);
    expect(rise(96) / rise(0)).toBeLessThan(0.78);
  });
  it("and no lower: 200 kg slows him no more than 96 kg", () => {
    expect(topSpeed(200)).toBe(topSpeed(96));
    expect(rise(200)).toBe(rise(96));
  });
  it("between, linearly: 64 kg is half way to the floors", () => {
    expect(carryFactors(64, MATTER)).toEqual({ run: 0.8, jump: 0.875 });
    expect(topSpeed(64)).toBeCloseTo(0.8 * topSpeed(0), 0);
  });
  it("a 2 kg word changes nothing, nor anything up to 32 kg: the trace is identical", () => {
    const empty = trace(0);
    expect(trace(2)).toEqual(empty);
    expect(trace(32)).toEqual(empty);
    expect(trace(40)).not.toEqual(empty);
  });
  it("putting it down restores him at once: the next step runs at full speed", () => {
    const w = scene(96);
    run(w, 2, [{ t: "move", x: 1 }]);
    w.heldKg = 0;
    run(w, 1);
    expect(Math.abs(w.wizard.vx)).toBeCloseTo(topSpeed(0), 0);
  });
  it("his load on what he stands on is he and what he holds", () => {
    const w = scene(96);
    expect(loadOf(w, MATTER.jayMassKg)?.massKg).toBe(166);
    w.heldKg = 0;
    expect(loadOf(w, MATTER.jayMassKg)?.massKg).toBe(70);
  });
});
