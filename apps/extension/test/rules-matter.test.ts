// @vitest-environment happy-dom
// P3 B1, rules as matter: a horizontal rule is a row of segments, one group held by the page,
// welded to each other, its painted thickness setting mass and strength (RULE_MATERIAL). The sim
// has no rule code: these are the laws (L3, the run's bending, P2 B2's hinge) on a rule measured
// and built as the game builds it (measureRule, then matterOf).
import { afterEach, describe, expect, it, vi } from "vitest";
import { sourceOf } from "@webwiz/adapters";
import { DEFAULT_PROP_PHYSICS, LETTER_PIECE_PHYSICS } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics, type FractureGate, type StrikeRecord } from "@webwiz/sim";
import { matterOf } from "../lib/matter";
import { measureRule } from "../lib/rule-pieces";

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

const T = LETTER_PIECE_PHYSICS;
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const X0 = 300, Y = 400;

/** An `<hr>` from X0, `length` px long and `t` px thick, measured and admitted as the game does. */
const rule = (t: number, length = 240) => {
  const hr = document.body.appendChild(document.createElement("hr"));
  vi.spyOn(hr, "getBoundingClientRect").mockReturnValue(new DOMRect(X0, Y, length, t));
  vi.spyOn(window, "getComputedStyle").mockReturnValue({
    visibility: "visible", opacity: "1", transform: "none", clipPath: "none", backgroundImage: "none",
    boxShadow: "none", filter: "none", borderRadius: "0px", borderLeftWidth: "0px", borderRightWidth: "0px",
    borderTopWidth: "0px", borderBottomWidth: "0px", backgroundColor: "rgb(100, 120, 130)", content: "normal",
  } as CSSStyleDeclaration);
  const platform = { x0: X0, x1: X0 + length, y: Y, kind: "rule" as const, blockId: -1, charStart: 0, charEnd: 0, source: sourceOf(hr) };
  const words = measureRule(hr, { ...platform, id: 0 }, { x: 0, y: 0, w: 2000, h: 1000 }, 1, false, 16);
  const level = buildLevel({ platforms: [platform], solids: [], width: 2000, height: 1000, contentEmPx: 16 });
  const physics = createPhysics({ level, physics: DEFAULT_PROP_PHYSICS, gravityPx: 2400, rng: seededRng(1), pieces: T });
  const { atoms, assembly } = matterOf(words, DEFAULT_PROP_PHYSICS, T);
  expect(physics.addCompound(atoms, undefined, assembly)).not.toBeNull();
  return { physics, keys: atoms.map((a) => a.key) };
};
/** Jay's kick (sim impacts.ts kickRecord) into the rule's end: from the right, or mirrored from the left. */
const kick = (t: number, length: number, dir: -1 | 1): StrikeRecord => {
  const y = Y + t / 2, end = dir < 0 ? X0 + length : X0;
  return { from: { x: end - dir * 20, y }, to: { x: end + dir * 2, y }, v: { x: dir * T.kickSpeed, y: -T.kickLift * T.kickSpeed }, mass: T.kickMass, half: { x: 0, y: 8 } };
};
/** What a kick does, with segments named by index from the left. */
const outcome = (t: number, dir: -1 | 1, length = 240) => {
  const { physics: p, keys } = rule(t, length);
  const at = (key: string) => keys.indexOf(key);
  p.strike(kick(t, length, dir), open);
  const cuts = p.takeEvents().flatMap((e) => (e.kind === "cut" ? [[at(e.a), at(e.b)].sort((a, b) => a - b) as [number, number]] : []));
  const hinges = p.compounds().loose.flatMap((id) => { const h = p.hinge(id); return h ? [at(h.atom)] : []; });
  return { n: keys.length, cuts, hinges, attached: p.compounds().attached.length, loose: p.compounds().loose.length };
};
/** How many joints in from the kicked end a cut is. */
const jointsIn = ([a]: [number, number], n: number, dir: -1 | 1) => (dir < 0 ? n - 2 - a : a);

describe("B1: rules as matter", () => {
  it("a kick snaps a 1 px rule at the joint next to the boot; the rest hangs from its far end", () => {
    const o = outcome(1, -1);
    expect(o.n).toBe(8);
    expect(o.cuts).toEqual([[6, 7]]);
    expect(o.hinges).toEqual([0]);
    expect(o.attached).toBe(0);
  });

  it("a 4 px rule holds the kick: it comes off whole and hangs at its hinge before it breaks", () => {
    const o = outcome(4, -1);
    expect(o.cuts).toEqual([]);
    expect(o.loose).toBe(1);
    expect(o.hinges).toEqual([0]);
  });

  it("mirroring the kick mirrors the result", () => {
    for (const t of [1, 2, 3, 4]) {
      const r = outcome(t, -1), l = outcome(t, 1), flip = (i: number) => r.n - 1 - i;
      expect(l.hinges).toEqual(r.hinges.map(flip));
      expect(l.cuts).toEqual(r.cuts.map(([a, b]) => [flip(b), flip(a)]));
    }
  });

  it("thickness sets strength: a thicker rule breaks farther from the boot, the thickest not at all", () => {
    const where = [1, 2, 3].map((t) => { const o = outcome(t, -1); expect(o.cuts).toHaveLength(1); return jointsIn(o.cuts[0]!, o.n, -1); });
    expect(where[0]).toBe(0);
    expect(where[1]!).toBeGreaterThan(where[0]!);
    expect(where[2]!).toBeGreaterThan(where[1]!);
    expect(outcome(4, -1).cuts).toEqual([]);
  });

  it("a long rule is at most 16 segments, and a 1 px one still snaps next to the boot", () => {
    const o = outcome(1, -1, 900);
    expect(o.n).toBe(16);
    expect(o.cuts).toEqual([[14, 15]]);
  });
});
