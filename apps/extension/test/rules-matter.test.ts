// @vitest-environment happy-dom
// P3 B1, rules as matter: a horizontal rule is a row of segments, one group held by the page,
// welded to each other, its painted thickness setting mass and strength, and made of one of
// RULE_MATERIAL's materials: glass (brittle: its crack runs on), wood (snaps once or twice) or wire
// (flexible: hangs whole). Each weld has its own flaw, so breaks land unevenly. The sim has no rule
// code: these are the laws (L3, the run's bending and its running crack, P2 B2's hinge) on a rule
// measured and built as the game builds it (measureRule, then matterOf).
import { afterEach, describe, expect, it, vi } from "vitest";
import { sourceOf } from "@webwiz/adapters";
import { DEFAULT_PROP_PHYSICS, LETTER_PIECE_PHYSICS, RULE_MATERIAL, type RuleMaterialName, type RuleMaterialSpec } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics, type FractureGate, type StrikeRecord } from "@webwiz/sim";
import { matterOf } from "../lib/matter";
import { measureRule, ruleMaterialOf } from "../lib/rule-pieces";
import { isRuleSource } from "../lib/source";

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

const T = LETTER_PIECE_PHYSICS;
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const X0 = 300, Y = 400;

/** A rule's material, by name, or with some of its numbers changed (the plants, flaw-free runs). */
type Made = RuleMaterialName | RuleMaterialSpec;
const specOf = (m: Made): RuleMaterialSpec => (typeof m === "string" ? RULE_MATERIAL.materials[m] : m);
/**
 * An `<hr>` from X0, `length` px long and `t` px thick, measured and admitted as the game does. It
 * is the page's `place`-th element (its place picks its flaws), made of `made` (by default, what
 * its place makes it: ruleMaterialOf).
 */
const measured = (t: number, length = 240, place = 0) => {
  document.body.replaceChildren();
  for (let i = 0; i < place; i++) document.body.appendChild(document.createElement("p"));
  const hr = document.body.appendChild(document.createElement("hr"));
  vi.spyOn(hr, "getBoundingClientRect").mockReturnValue(new DOMRect(X0, Y, length, t));
  vi.spyOn(window, "getComputedStyle").mockReturnValue({
    visibility: "visible", opacity: "1", transform: "none", clipPath: "none", backgroundImage: "none",
    boxShadow: "none", filter: "none", borderRadius: "0px", borderLeftWidth: "0px", borderRightWidth: "0px",
    borderTopWidth: "0px", borderBottomWidth: "0px", backgroundColor: "rgb(100, 120, 130)", content: "normal",
  } as CSSStyleDeclaration);
  const platform = { x0: X0, x1: X0 + length, y: Y, kind: "rule" as const, blockId: -1, charStart: 0, charEnd: 0, source: sourceOf(hr) };
  return { platform, words: measureRule(hr, { ...platform, id: 0 }, { x: 0, y: 0, w: 2000, h: 1000 }, 1, false, 16) };
};
const rule = (t: number, length = 240, made?: Made, place = 0) => {
  const { platform, words } = measured(t, length, place);
  const level = buildLevel({ platforms: [platform], solids: [], width: 2000, height: 1000, contentEmPx: 16 });
  const physics = createPhysics({ level, physics: DEFAULT_PROP_PHYSICS, gravityPx: 2400, rng: seededRng(1), pieces: T });
  const { atoms, assembly } = matterOf(words, DEFAULT_PROP_PHYSICS, T, made === undefined ? undefined : specOf(made));
  expect(physics.addCompound(atoms, undefined, assembly)).not.toBeNull();
  return { physics, keys: atoms.map((a) => a.key) };
};
/** Jay's kick (sim impacts.ts kickRecord) into the rule's end: from the right, or mirrored from the left. */
const kick = (t: number, length: number, dir: -1 | 1): StrikeRecord => {
  const y = Y + t / 2, end = dir < 0 ? X0 + length : X0;
  return { from: { x: end - dir * 20, y }, to: { x: end + dir * 2, y }, v: { x: dir * T.kickSpeed, y: -T.kickLift * T.kickSpeed }, mass: T.kickMass, half: { x: 0, y: 8 } };
};
/** What a kick does, with segments named by index from the left. */
const outcome = (t: number, dir: -1 | 1, length = 240, made?: Made, place = 0) => {
  vi.restoreAllMocks();
  const { physics: p, keys } = rule(t, length, made, place);
  const at = (key: string) => keys.indexOf(key);
  p.strike(kick(t, length, dir), open);
  const cuts = p.takeEvents().flatMap((e) => (e.kind === "cut" ? [[at(e.a), at(e.b)].sort((a, b) => a - b) as [number, number]] : []));
  const hinges = p.compounds().loose.flatMap((id) => { const h = p.hinge(id); return h ? [at(h.atom)] : []; });
  return { n: keys.length, cuts, hinges, attached: p.compounds().attached.length, loose: p.compounds().loose.length, pieces: p.compounds().attached.length + p.compounds().loose.length };
};

const flawless = (m: RuleMaterialName): RuleMaterialSpec => ({ ...RULE_MATERIAL.materials[m], flaw: 0 });
const PLACES = [0, 1, 2, 3, 4, 5, 6, 7];

describe("B1: rules as matter", () => {
  it("each rule is made of one material, the same every time, in the materials' shares", () => {
    // A measured rule's material comes from its selector alone, and is the same when measured again.
    const made = (place: number) => {
      vi.restoreAllMocks();
      const source = measured(1, 240, place).words[0]?.source;
      if (!source || !isRuleSource(source)) throw new Error("not a rule");
      return { selector: source.selector, name: ruleMaterialOf(source.selector).name };
    };
    for (const place of [0, 1, 2, 3, 4]) expect(made(place)).toEqual(made(place));
    expect(made(3).selector).toBe("body > *:nth-child(4)");
    // The shares, over the selectors of 400 places (structural paths, as measureRule makes them).
    const names = Array.from({ length: 400 }, (_, i) => ruleMaterialOf(`body > *:nth-child(${i + 1})`).name);
    const all = Object.entries(RULE_MATERIAL.materials), total = all.reduce((s, [, m]) => s + m.weight, 0);
    for (const [name, m] of all) expect(Math.abs(names.filter((n) => n === name).length / 400 - m.weight / total)).toBeLessThan(0.08);
  });

  it("brittleness: the same thin rule shatters as glass, snaps in a few as wood, and at most once as wire", () => {
    for (const place of PLACES) {
      const [glass = 0, wood = 0, wire = 0] = (["glass", "wood", "wire"] as const).map((m) => outcome(1, -1, 240, m, place).pieces);
      expect(glass).toBeGreaterThanOrEqual(5);
      expect(wood).toBeGreaterThanOrEqual(2);
      expect(wood).toBeLessThanOrEqual(4);
      expect(glass).toBeGreaterThan(wood);
      expect(wire).toBeLessThanOrEqual(2);
    }
  });

  it("a brittle crack runs on past its first break; a crack that doesn't stops there", () => {
    const glass = outcome(1, -1, 240, flawless("glass"));
    expect(glass.cuts.length).toBeGreaterThanOrEqual(4);
    const once = outcome(1, -1, 240, { ...flawless("glass"), crackCarry: 0 });
    expect(once.cuts).toEqual([[8, 9]]);
    // Glass snaps clean (P3 B3): no hinge.
    expect(once.hinges).toEqual([]);
  });

  it("by material, a break may leave a rule hanging (P3 B3): wood and wire hinge, glass falls clean", () => {
    const glass = outcome(1, -1, 240, { ...flawless("glass"), crackCarry: 0 });
    const wood = outcome(1, -1, 240, { ...flawless("glass"), crackCarry: 0, hinges: true });
    expect(glass.cuts).toEqual(wood.cuts);
    expect(glass.hinges).toEqual([]);
    expect(wood.hinges).toEqual([0]);
  });

  it("flaws: rules of one material break in different places; without flaws, all alike", () => {
    const shapes = (made: (place: number) => Made) => new Set(PLACES.map((place) => JSON.stringify(outcome(2, -1, 240, made(place), place).cuts)));
    expect(shapes(() => "wood").size).toBeGreaterThan(1);
    expect(shapes(() => flawless("wood")).size).toBe(1);
  });

  it("thickness sets strength: for every material, a thicker rule breaks into no more pieces, and at 4 px wire holds whole", () => {
    for (const m of ["glass", "wood", "wire"] as const) for (const place of PLACES.slice(0, 4)) {
      const pieces = [1, 2, 3, 4].map((t) => outcome(t, -1, 240, m, place).pieces);
      for (let i = 1; i < pieces.length; i++) expect(pieces[i]!).toBeLessThanOrEqual(pieces[i - 1]!);
    }
    const wire = outcome(4, -1, 240, "wire");
    expect(wire.cuts).toEqual([]);
    expect(wire.loose).toBe(1);
    expect(wire.hinges).toEqual([0]);
  });

  it("without flaws, mirroring the kick mirrors the result", () => {
    for (const m of ["glass", "wood", "wire"] as const) for (const t of [1, 2, 3, 4]) {
      const r = outcome(t, -1, 240, flawless(m)), l = outcome(t, 1, 240, flawless(m)), flip = (i: number) => r.n - 1 - i;
      expect(l.hinges.sort()).toEqual(r.hinges.map(flip).sort());
      expect(l.cuts.map(String).sort()).toEqual(r.cuts.map(([a, b]) => [flip(b), flip(a)]).map(String).sort());
    }
  });

  it("a long rule is at most 16 segments", () => {
    expect(outcome(1, -1, 900, "wood").n).toBe(16);
  });
});
