// ADR-029, decision 5 and T9: Jay's weight goes to what he stands on, as a force at the
// points where his feet meet it. A rule balanced on a support tips toward his end.
import { describe, expect, it } from "vitest";
import { seededRng, type Command } from "@webwiz/protocol";
import type { PropPhysics } from "@webwiz/content";
import { FIXED_DT, createPhysics, createWorld, groundOf, loadOf, step, type JayLoad } from "../src/index.js";
import { TUNING, level } from "./support/movement.js";

const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const WIZ = { ...TUNING, wizardWidth: 54, airJumps: 1 };
const JAY_KG = 70; // ADR-029's starting value (packages/content, DEFAULT_JAY_MATTER)
const FLOOR = 1200;
/** A 40 px block under the middle of a 400 px rule: the rule can tip about 11° either way before an end meets the floor. */
const SUPPORT = { x: 480, y: FLOOR - 40, w: 40, h: 40, blockId: -1 };
const RULE = { x0: 300, x1: 700, h: 10 };

/** How much lower the left end is than the right end, px (y grows downward). */
const tilt = (p: { w: number; angle: number }) => -p.w * Math.sin(p.angle);

const scene = (weight: boolean, h: number = RULE.h) => {
  const lv = level({ width: 1000, height: FLOOR, solids: [SUPPORT] });
  const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(7) });
  const id = physics.addProp({ kind: "crate", x: (RULE.x0 + RULE.x1) / 2, y: SUPPORT.y - h / 2, w: RULE.x1 - RULE.x0, h });
  if (id === null) throw new Error("no rule");
  physics.placeProp(id, (RULE.x0 + RULE.x1) / 2, SUPPORT.y - h / 2); // a new prop is held until put down
  for (let i = 0; i < 30; i++) physics.step(); // it settles across the support
  // Jay above the rule, his left foot 10 px from its left end.
  const world = createWorld(lv, WIZ, { x: RULE.x0 + 10, y: SUPPORT.y - h - WIZ.wizardHeight - 2 });
  world.surfaces = physics.surfaces();
  const tick = (commands: Command[] = []) => {
    if (weight) physics.bear(loadOf(world, JAY_KG));
    physics.step();
    world.surfaces = physics.surfaces();
    step(world, commands, FIXED_DT);
  };
  const rule = () => physics.props().find((p) => p.id === id)!;
  return { world, physics, id, tick, rule };
};
const steps = (s: number) => Math.round(s / FIXED_DT);

/** The load on a prop (not on the page). */
const propLoad = (l: JayLoad | null): Extract<JayLoad, { id: number }> => {
  if (!l || !("id" in l)) throw new Error("not a prop load");
  return l;
};

describe("Jay's weight (ADR-029, decision 5)", () => {
  it("T9: a rule across a support tips toward the end he stands on within 0.5 s, and back when he walks to the other end", () => {
    const s = scene(true);
    expect(Math.abs(tilt(s.rule()))).toBeLessThan(0.5); // level before he arrives
    for (let i = 0; i < steps(0.5); i++) s.tick();
    expect(groundOf(s.world.wizard)).toMatchObject({ kind: "prop", id: s.id });
    expect(tilt(s.rule())).toBeGreaterThan(30); // the left end is down, near the floor
    // He walks to the right end and stops there.
    s.tick([{ t: "move", x: 1 }]);
    for (let i = 0; i < steps(3) && s.world.wizard.x + s.world.wizard.w < RULE.x1 - 10; i++) s.tick();
    s.tick([{ t: "move", x: 0 }]);
    for (let i = 0; i < steps(0.5); i++) s.tick();
    expect(groundOf(s.world.wizard)).toMatchObject({ kind: "prop", id: s.id });
    expect(tilt(s.rule())).toBeLessThan(-30); // now the right end is down
  });

  it("P3 B2: on a thin rule tipped over the support's corner, he walks across the fulcrum on it: the support under it is neither a wall nor a floor", () => {
    // 4 px thin: on the slope his flat box's low corner dips under the rule's top, beside or over
    // the support's corner. The rule lies over the support there, so the support neither stops
    // him (a side hit) nor stands him on itself and lets the rule go (the no-crushing clamp).
    const s = scene(true, 4);
    for (let i = 0; i < steps(0.5); i++) s.tick();
    expect(tilt(s.rule())).toBeGreaterThan(20); // his end is down
    s.tick([{ t: "move", x: 1 }]);
    const past = SUPPORT.x + SUPPORT.w + 80;
    let off = 0;
    for (let i = 0; i < steps(3) && s.world.wizard.x + s.world.wizard.w / 2 < past; i++) {
      s.tick();
      if (groundOf(s.world.wizard)?.kind !== "prop" || s.world.wizard.droppingProp !== null) off++;
    }
    expect(s.world.wizard.x + s.world.wizard.w / 2).toBeGreaterThanOrEqual(past); // not stopped at the support
    expect(off).toBeLessThan(3); // never let go of the rule (a step or two airborne as it swings is fine)
    s.tick([{ t: "move", x: 0 }]);
    for (let i = 0; i < steps(0.5); i++) s.tick();
    expect(groundOf(s.world.wizard)).toMatchObject({ kind: "prop", id: s.id });
    expect(tilt(s.rule())).toBeLessThan(-20); // and the other end went down
  });

  it("without his weight, the same rule doesn't move while he stands on its end", () => {
    const s = scene(false);
    for (let i = 0; i < steps(0.5); i++) s.tick();
    expect(groundOf(s.world.wizard)).toMatchObject({ kind: "prop", id: s.id });
    expect(Math.abs(tilt(s.rule()))).toBeLessThan(2);
  });

  it("puts the load where his feet meet the prop's top, at his mass, and nothing when he isn't on a prop", () => {
    const s = scene(true);
    expect(loadOf(s.world, JAY_KG)).toBeNull(); // in the air
    for (let i = 0; i < 5; i++) s.tick();
    const load = propLoad(loadOf(s.world, JAY_KG));
    expect(load).toMatchObject({ id: s.id, massKg: JAY_KG });
    expect(load.points).toHaveLength(2);
    const [a, b] = load.points;
    expect(a!.x).toBeCloseTo(s.world.wizard.x, 6);
    expect(b!.x).toBeCloseTo(s.world.wizard.x + s.world.wizard.w, 6);
    // On the rule's top as it is now (it has started to tip).
    const r = s.rule();
    const topAt = (x: number) => r.y + (x - r.x) * Math.tan(r.angle) - r.h / 2 / Math.cos(r.angle);
    for (const p of load.points) expect(p.y).toBeCloseTo(topAt(p.x), 0);
  });

  it("clips the load to the part of his feet over the prop", () => {
    const s = scene(true);
    s.world.wizard.x = RULE.x0 - 20; // his left 20 px hang off the end
    for (let i = 0; i < 3; i++) s.tick();
    const load = propLoad(loadOf(s.world, JAY_KG));
    expect(load.points[0]!.x).toBeCloseTo(RULE.x0, 0);
    expect(load.points[1]!.x).toBeCloseTo(s.world.wizard.x + s.world.wizard.w, 6);
  });
  it("on a word stacked on a word, his weight presses within the solver's range: the stack holds and he stays on top", () => {
    // pieces.spec's case (CI on #214): a 70 kg wizard on a 0.5 kg word on another word.
    const lv = level({ width: 1000, height: FLOOR });
    const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(7) });
    const put = (x: number, y: number, w: number) => {
      const id = physics.addProp({ kind: "word", x, y, w, h: 17 })!;
      physics.placeProp(id, x, y);
      return id;
    };
    const under = put(500, FLOOR - 8.5, 27);
    const top = put(500, FLOOR - 17 - 8.5, 35);
    for (let i = 0; i < 30; i++) physics.step();
    const world = createWorld(lv, WIZ, { x: 500 - WIZ.wizardWidth / 2, y: FLOOR - 34 - WIZ.wizardHeight - 2 });
    world.surfaces = physics.surfaces();
    for (let i = 0; i < steps(1.5); i++) {
      physics.bear(loadOf(world, JAY_KG));
      physics.step();
      world.surfaces = physics.surfaces();
      step(world, [], FIXED_DT);
    }
    expect(groundOf(world.wizard)).toMatchObject({ kind: "prop", id: top });
    const [u, t] = [under, top].map((id) => physics.props().find((p) => p.id === id)!);
    expect(Math.abs(t!.x - u!.x)).toBeLessThan(5); // still stacked
    expect(t!.y).toBeLessThan(u!.y - 10);
  });
});
