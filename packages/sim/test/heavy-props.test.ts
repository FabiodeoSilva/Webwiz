// ADR-029 point 10: heavy props. Carrying: held mass is a controller input; up to pushMassKg
// nothing changes, then run speed and jump height fall linearly to their floors at the carry
// limit (strainFactor × pushMassKg) and no lower. His load on a support is he and what he holds.
import { describe, expect, it } from "vitest";
import type { JayMatter, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { FIXED_DT, PX_PER_M, carryFactors, createPhysics, createWorld, loadOf, step, throwFactor, type World } from "../src/index.js";
import { TUNING, level, run } from "./support/movement.js";

const MATTER: JayMatter = { jayMassKg: 70, pushMassKg: 32, strainFactor: 3, supportSpeed: 30, hitImpulse: 200, pushGraceSteps: 6, carryRunFloor: 0.6, carryJumpFloor: 0.75 };
const FLOOR = 1000;
const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 0, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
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

describe("heavy props: throwing (ADR-029 point 10)", () => {
  const FULL = 32;
  it("throwFactor: full speed up to 32 kg, then equal energy", () => {
    expect(throwFactor(2, FULL)).toBe(1);
    expect(throwFactor(32, FULL)).toBe(1);
    for (const kg of [40, 64, 96, 200]) expect(kg * (1400 * throwFactor(kg, FULL)) ** 2).toBeCloseTo(32 * 1400 ** 2, 3);
  });
  /** A crate of `kg` thrown at 900 px/s (direction `dir`): its launch energy and its velocity as the solver has it. */
  const thrown = (kg: number, dir: 1 | -1 = 1) => {
    const lv = level({ width: 4000, height: 2000 });
    const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: 0, rng: seededRng(5) });
    const side = Math.sqrt((kg * PX_PER_M * PX_PER_M) / PROPS.density.crate);
    const id = physics.addProp({ kind: "crate", x: 2000, y: 1000, w: side, h: side })!;
    const mass = physics.mass(id);
    const f = throwFactor(mass, FULL);
    physics.throwProp(id, dir * 900 * f, -300 * f);
    physics.step();
    const p = physics.props().find((q) => q.id === id)!;
    return { mass, energy: 0.5 * mass * ((p.vx / PX_PER_M) ** 2 + (p.vy / PX_PER_M) ** 2), vx: p.vx, vy: p.vy };
  };
  it("throw energy is equal above 32 kg: a heavier prop leaves slower, with more momentum", () => {
    const at = [48, 96, 160].map((kg) => thrown(kg));
    for (const t of at) expect(t.energy).toBeCloseTo(at[0]!.energy, 0);
    expect(Math.abs(at[2]!.vx)).toBeLessThan(Math.abs(at[0]!.vx));
    expect(at[2]!.mass * Math.abs(at[2]!.vx)).toBeGreaterThan(at[0]!.mass * Math.abs(at[0]!.vx));
    expect(thrown(16).energy).toBeLessThan(at[0]!.energy); // a light one at full speed carries less
  });
  it("mirrored throws give mirrored launches", () => {
    const r = thrown(96, 1), l = thrown(96, -1);
    expect(l.vx).toBeCloseTo(-r.vx, 6);
    expect(l.vy).toBeCloseTo(r.vy, 6);
  });
});
