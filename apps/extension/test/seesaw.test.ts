// @vitest-environment happy-dom
// P3 B2, the seesaw: a rule resting across a narrow support tips under weight. There is no
// seesaw code: a B1 rule (measureRule, then matterOf), let go of the page whole, is one rigid
// body of welded segments; Jay's weight (ADR-029, decision 5) and what rests on it press it where
// they touch, and the support is its fulcrum.
import { afterEach, describe, expect, it, vi } from "vitest";
import { sourceOf } from "@webwiz/adapters";
import { DEFAULT_PROP_PHYSICS, DEFAULT_TUNING, LETTER_PIECE_PHYSICS, RULE_MATERIAL, type RuleMaterialName } from "@webwiz/content";
import { seededRng, type Command } from "@webwiz/protocol";
import { FIXED_DT, buildLevel, defaultMatterMaterial, type FractureGate, createPhysics, createWorld, groundOf, loadOf, progressiveMatter, step } from "@webwiz/sim";
import { matterOf } from "../lib/matter";
import { measureRule } from "../lib/rule-pieces";

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

const T = LETTER_PIECE_PHYSICS;
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const JAY_KG = 70;
const FLOOR = 900;
/** A 40 px block under the rule's middle: a 400 px rule tips about 11° before an end meets the floor. */
const SUPPORT = { x: 480, y: FLOOR - 40, w: 40, h: 40, blockId: -1 };
const LENGTH = 400, X0 = 300;

const measured = (t: number) => {
  document.body.replaceChildren();
  const hr = document.body.appendChild(document.createElement("hr"));
  vi.spyOn(hr, "getBoundingClientRect").mockReturnValue(new DOMRect(X0, 200, LENGTH, t));
  vi.spyOn(window, "getComputedStyle").mockReturnValue({
    visibility: "visible", opacity: "1", transform: "none", clipPath: "none", backgroundImage: "none",
    boxShadow: "none", filter: "none", borderRadius: "0px", borderLeftWidth: "0px", borderRightWidth: "0px",
    borderTopWidth: "0px", borderBottomWidth: "0px", backgroundColor: "rgb(100, 120, 130)", content: "normal",
  } as CSSStyleDeclaration);
  const platform = { x0: X0, x1: X0 + LENGTH, y: 200, kind: "rule" as const, blockId: -1, charStart: 0, charEnd: 0, source: sourceOf(hr) };
  return measureRule(hr, { ...platform, id: 0 }, { x: 0, y: 0, w: 2000, h: 1000 }, 1, false, 16);
};

const scene = (opts: { t?: number; material?: RuleMaterialName } = {}) => {
  const t = opts.t ?? 4;
  const words = measured(t);
  vi.restoreAllMocks();
  const level = buildLevel({ platforms: [], solids: [SUPPORT], width: 1000, height: FLOOR, contentEmPx: 16 });
  const physics = createPhysics({ level, physics: DEFAULT_PROP_PHYSICS, gravityPx: DEFAULT_TUNING.gravity, rng: seededRng(1), pieces: T });
  const { atoms, assembly } = matterOf(words, DEFAULT_PROP_PHYSICS, T, RULE_MATERIAL.materials[opts.material ?? "wood"]);
  // On the page 2 px over the support, its middle over the support's middle, its attachment to
  // the page already gone; a light tap on its top settles it (a run with no attachment comes
  // off whole, L3) and it falls the 2 px onto the support.
  const dy = SUPPORT.y - 2 - t / 2 - atoms[0]!.y;
  if (physics.addCompound(atoms.map((a) => ({ ...a, y: a.y + dy })), atoms.map(() => false), assembly) === null) throw new Error("no rule");
  const top = SUPPORT.y - 2 - t, mid = X0 + LENGTH / 2;
  physics.strike({ from: { x: mid, y: top - 20 }, to: { x: mid, y: top + 1 }, v: { x: 0, y: 10 }, mass: 0.01, half: { x: 0, y: 2 } }, open);
  const [id] = physics.compounds().loose;
  if (id === undefined || physics.compounds().loose.length !== 1 || physics.compounds().attached.length !== 0) throw new Error(`the rule didn't come off whole: ${JSON.stringify(physics.compounds())}`);
  for (let i = 0; i < 30; i++) physics.step();
  const rule = () => physics.props().find((p) => p.id === id)!;
  return { physics, id, rule, level, t };
};
/**
 * A loose word as the plank (architect, on #327): `n` letters of 10 × 18 px, the letters' own
 * material (what matterOf gives every word), one group, off the page the same way as the rule.
 */
const wordScene = (opts: { n?: number; w?: number; h?: number; support?: typeof SUPPORT } = {}) => {
  const { n = 24, w = 10, h: t = 18, support = SUPPORT } = opts;
  const x0 = support.x + support.w / 2 - (n * w) / 2;
  const level = buildLevel({ platforms: [], solids: [support], width: 1000, height: FLOOR, contentEmPx: 16 });
  const physics = createPhysics({ level, physics: DEFAULT_PROP_PHYSICS, gravityPx: DEFAULT_TUNING.gravity, rng: seededRng(1), pieces: T });
  const material = defaultMatterMaterial(DEFAULT_PROP_PHYSICS, T);
  const y = support.y - t / 2;
  const atoms = Array.from({ length: n }, (_, i) => ({ key: `l${i}`, x: x0 + i * w + w / 2, y, w, h: t, material, group: "w" }));
  if (physics.addCompound(atoms, atoms.map(() => false), progressiveMatter()) === null) throw new Error("no word");
  const mid = support.x + support.w / 2, top = y - t / 2;
  physics.strike({ from: { x: mid, y: top - 20 }, to: { x: mid, y: top + 1 }, v: { x: 0, y: 10 }, mass: 0.01, half: { x: 0, y: 2 } }, open);
  const [id] = physics.compounds().loose;
  if (id === undefined || physics.compounds().loose.length !== 1 || physics.compounds().attached.length !== 0) throw new Error(`the word didn't come off whole: ${JSON.stringify(physics.compounds())}`);
  for (let i = 0; i < 30; i++) physics.step();
  const rule = () => physics.props().find((p) => p.id === id)!;
  return { physics, id, rule, level, t, x0, length: n * w };
};
const steps = (s: number) => Math.round(s / FIXED_DT);
/** How much lower the left end is than the right, px. */
const tilt = (p: { w: number; angle: number }) => -p.w * Math.sin(p.angle);

/** Jay, his weight on what he stands on (ADR-029, decision 5), standing still at `x` (his left) just above the rule. */
const withJay = (s: ReturnType<typeof scene>, x: number, weight = true, dropPx = 2) => {
  const world = createWorld(s.level, DEFAULT_TUNING, { x, y: s.rule().y - s.t / 2 - DEFAULT_TUNING.wizardHeight - dropPx });
  world.surfaces = s.physics.surfaces();
  const tick = (commands: Command[] = []) => {
    if (weight) s.physics.bear(loadOf(world, JAY_KG));
    s.physics.step();
    world.surfaces = s.physics.surfaces();
    step(world, commands, FIXED_DT);
  };
  return { world, tick };
};
/** A crate (a prop with no page source) put down on the rule with its middle at x. */
const putOn = (s: ReturnType<typeof scene>, x: number, w: number, h: number, kind: "crate" | "word" = "crate") => {
  const y = s.rule().y - s.t / 2 - h / 2 - 1;
  const id = s.physics.addProp({ kind, x, y, w, h });
  if (id === null) throw new Error("no prop");
  s.physics.placeProp(id, x, y);
  return id;
};
const propOf = (s: ReturnType<typeof scene>, id: number) => s.physics.props().find((p) => p.id === id)!;

describe("B2: the seesaw (no seesaw code: a B1 rule across a support, and weight)", () => {
  it("T9 for rules: the rule tips toward the end he stands on within 0.5 s, and back when he walks to the other end", () => {
    const s = scene();
    expect(Math.abs(tilt(s.rule()))).toBeLessThan(0.5); // level before he arrives
    const j = withJay(s, X0 + 10);
    for (let i = 0; i < steps(0.5); i++) j.tick();
    expect(groundOf(j.world.wizard)).toMatchObject({ kind: "prop", id: s.id });
    expect(tilt(s.rule())).toBeGreaterThan(30); // the left end is down, near the floor
    j.tick([{ t: "move", x: 1 }]);
    // Past the fulcrum to the other side, then he stands there.
    const past = SUPPORT.x + SUPPORT.w + 80;
    for (let i = 0; i < steps(3) && j.world.wizard.x + j.world.wizard.w / 2 < past; i++) j.tick();
    j.tick([{ t: "move", x: 0 }]);
    for (let i = 0; i < steps(0.5); i++) j.tick();
    expect(groundOf(j.world.wizard)).toMatchObject({ kind: "prop", id: s.id });
    expect(tilt(s.rule())).toBeLessThan(-30); // now the right end is down
  });

  it("without his weight, the same rule stays level under him", () => {
    const s = scene();
    const j = withJay(s, X0 + 10, false);
    for (let i = 0; i < steps(0.5); i++) j.tick();
    expect(groundOf(j.world.wizard)).toMatchObject({ kind: "prop", id: s.id });
    expect(Math.abs(tilt(s.rule()))).toBeLessThan(2);
  });

  it("wood and wire of every thickness, and thick glass, hold him whole and tip toward him", () => {
    for (const [material, t] of [["wood", 1], ["wood", 4], ["wire", 1], ["wire", 4], ["glass", 4]] as const) {
      const s = scene({ t, material });
      const j = withJay(s, X0 + LENGTH - 10 - DEFAULT_TUNING.wizardWidth);
      for (let i = 0; i < steps(0.5); i++) j.tick();
      expect(s.physics.compounds().loose, `${material} ${t} px`).toEqual([s.id]);
      expect(tilt(s.rule()), `${material} ${t} px`).toBeLessThan(-30);
    }
  });

  it("thin glass is brittle: it snaps under him instead of tipping", () => {
    for (const t of [1, 2, 3]) {
      const s = scene({ t, material: "glass" });
      const j = withJay(s, X0 + 10);
      for (let i = 0; i < steps(0.5); i++) j.tick();
      expect(s.physics.compounds().loose.length, `${t} px`).toBeGreaterThan(1);
    }
  });

  it("a stack on one end lifts the other; the same stack over the support doesn't", () => {
    const stack = (x: number) => {
      const s = scene();
      for (let k = 0; k < 3; k++) { putOn(s, x, 40, 30); for (let i = 0; i < 20; i++) s.physics.step(); }
      for (let i = 0; i < steps(1); i++) s.physics.step();
      return s;
    };
    expect(tilt(stack(X0 + 30).rule())).toBeGreaterThan(30); // left end down, right end up
    expect(tilt(stack(X0 + LENGTH - 30).rule())).toBeLessThan(-30);
    expect(Math.abs(tilt(stack(SUPPORT.x + SUPPORT.w / 2).rule()))).toBeLessThan(2);
  });

  it("jumping onto the high end throws a light object off the low end, the same every time", () => {
    const run = () => {
      const s = scene();
      const word = putOn(s, X0 + 25, 30, 17, "word"); // a loose word tips its end down
      for (let i = 0; i < steps(1); i++) s.physics.step();
      const before = { tilt: tilt(s.rule()), y: propOf(s, word).y };
      // He lands on the high (right) end from 200 px up.
      const j = withJay(s, X0 + LENGTH - 10 - DEFAULT_TUNING.wizardWidth, true, 200);
      let top = before.y;
      for (let i = 0; i < steps(1.5); i++) { j.tick(); top = Math.min(top, propOf(s, word).y); }
      return { before, rise: before.y - top, end: propOf(s, word) };
    };
    const a = run(), b = run();
    expect(a.before.tilt).toBeGreaterThan(30); // the low end is the word's
    expect(a.rise).toBeGreaterThan(60); // thrown well clear of the rule
    expect(b).toEqual(a); // deterministic
  });

  it("without his weight, landing on the high end throws nothing", () => {
    const s = scene();
    const word = putOn(s, X0 + 25, 30, 17, "word");
    for (let i = 0; i < steps(1); i++) s.physics.step();
    const y0 = propOf(s, word).y;
    const j = withJay(s, X0 + LENGTH - 10 - DEFAULT_TUNING.wizardWidth, false, 200);
    let top = y0;
    for (let i = 0; i < steps(1.5); i++) { j.tick(); top = Math.min(top, propOf(s, word).y); }
    expect(y0 - top).toBeLessThan(10);
  });

  it("a loose word holds him (architect, on #327): he stands on its end and walks across it, and it stays whole", () => {
    // Its letters' bonds fail by bending (L3) or impact, never by the steady friction of the
    // support under his weight: the letters' axial yield is for impacts.
    const WIDE = { x: 100, y: FLOOR - 40, w: 800, h: 40, blockId: -1 };
    const s = wordScene({ n: 8, support: WIDE });
    const j = withJay(s as unknown as ReturnType<typeof scene>, s.x0 + s.length - 4 - DEFAULT_TUNING.wizardWidth);
    for (let i = 0; i < steps(1); i++) j.tick();
    expect(groundOf(j.world.wizard)).toMatchObject({ kind: "prop", id: s.id });
    expect(s.physics.compounds().loose).toEqual([s.id]); // stood on its end
    j.tick([{ t: "move", x: -1 }]);
    for (let i = 0; i < steps(2) && j.world.wizard.x > s.x0 + 2; i++) j.tick();
    expect(j.world.wizard.x).toBeLessThanOrEqual(s.x0 + 2); // across it
    j.tick([{ t: "move", x: 0 }]);
    for (let i = 0; i < steps(0.5); i++) j.tick();
    expect(s.physics.compounds().loose).toEqual([s.id]); // and it held
  });
  it("a body-text word across the support snaps under him (architect, on #327): its letters fail by bending", () => {
    // 16 letters of 10 × 18 px over the 40 px support, him at one end: a lever, and the letters'
    // welds (P2's tuning) don't carry him. A correct result, as thin glass.
    const s = wordScene({ n: 16 });
    expect(s.physics.compounds().loose).toEqual([s.id]); // it holds itself
    const j = withJay(s as unknown as ReturnType<typeof scene>, s.x0 + s.length - 4 - DEFAULT_TUNING.wizardWidth);
    for (let i = 0; i < steps(1); i++) j.tick();
    expect(s.physics.compounds().loose.length).toBeGreaterThan(1);
  });

  it("a 16-letter word on a wide support holds itself, and him at its middle and at one end (architect, on #327)", () => {
    // The support's push spread under the atoms touching it, by width × the load above them; his
    // weight ramping on over 6 steps; the solver's rebound (no real gap, impactGapPx) is no impact.
    const WIDE = { x: 100, y: FLOOR - 40, w: 800, h: 40, blockId: -1 };
    const alone = wordScene({ n: 16, support: WIDE });
    for (let i = 0; i < steps(2); i++) alone.physics.step();
    expect(alone.physics.compounds().loose).toEqual([alone.id]);
    for (const end of [false, true]) {
      const s = wordScene({ n: 16, support: WIDE });
      const x = end ? s.x0 + s.length - 4 - DEFAULT_TUNING.wizardWidth : s.x0 + s.length / 2 - DEFAULT_TUNING.wizardWidth / 2;
      const j = withJay(s as unknown as ReturnType<typeof scene>, x);
      for (let i = 0; i < steps(2); i++) j.tick();
      expect(groundOf(j.world.wizard), end ? "at one end" : "at its middle").toMatchObject({ kind: "prop", id: s.id });
      expect(s.physics.compounds().loose, end ? "at one end" : "at its middle").toEqual([s.id]);
    }
  });
});
