// @vitest-environment happy-dom
// P3 B3, frames as matter: a box's borders are four sides of atoms, each a row of segments as a
// rule is, bonded along each side and at the corners where two sides meet, held by the page, made
// of one material for the element, its thickness setting strength. Measured and built as the game
// builds them (measurePaint, then matterOf); the sim has no frame code.
import { afterEach, describe, expect, it, vi } from "vitest";
import { boxSolids, rulesOf, sourceOf } from "@webwiz/adapters";
import { DEFAULT_PROP_PHYSICS, LETTER_PIECE_PHYSICS, RULE_MATERIAL, type RuleMaterialName, type RuleMaterialSpec } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics, type FractureGate, type StrikeRecord } from "@webwiz/sim";
import { matterOf } from "../lib/matter";
import { measurePaint } from "../lib/paint-pieces";
import { ruleSegmentCount } from "../lib/rule-pieces";
import { isSidePaint } from "../lib/source";
import type { LiveWord } from "../lib/pieces";

afterEach(() => { vi.restoreAllMocks(); document.body.replaceChildren(); });

const T = LETTER_PIECE_PHYSICS;
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const BOX = { x: 300, y: 400, w: 200, h: 160 };
type Widths = { top: number; right: number; bottom: number; left: number };
type Extra = Partial<Record<string, string>>;

/** A `<div>` framed by `w` (px per side), measured as the game measures it: one list of words per side. */
const measured = (w: Widths, extra: Extra = {}, inTable = false) => {
  document.body.replaceChildren();
  const holder = inTable ? document.body.appendChild(document.createElement("table")).appendChild(document.createElement("tr")) : document.body;
  const el = holder.appendChild(document.createElement(inTable ? "td" : "div"));
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue(new DOMRect(BOX.x, BOX.y, BOX.w, BOX.h));
  const paint = "rgb(20, 80, 100)";
  vi.spyOn(window, "getComputedStyle").mockReturnValue({
    visibility: "visible", opacity: "1", transform: "none", clipPath: "none", filter: "none", boxShadow: "none", borderRadius: "0px",
    borderImageSource: "none", backgroundImage: "none", backgroundClip: "border-box", backgroundColor: "rgba(0, 0, 0, 0)", content: "none",
    borderTopWidth: `${w.top}px`, borderRightWidth: `${w.right}px`, borderBottomWidth: `${w.bottom}px`, borderLeftWidth: `${w.left}px`,
    borderTopStyle: "solid", borderRightStyle: "solid", borderBottomStyle: "solid", borderLeftStyle: "solid",
    borderTopColor: paint, borderRightColor: paint, borderBottomColor: paint, borderLeftColor: paint, ...extra,
  } as unknown as CSSStyleDeclaration);
  const geometry = rulesOf(boxSolids({ left: BOX.x, top: BOX.y, right: BOX.x + BOX.w, bottom: BOX.y + BOX.h }, { background: false, ...w }, true, true));
  const source = sourceOf(el);
  const platforms = geometry.platforms.map((p, id) => ({ ...p, id, source }));
  const solids = geometry.solids.map((s, id) => ({ ...s, id, source }));
  const words: LiveWord[] = [...solids.flatMap((s) => measurePaint(el, s, 0, 16, true)), ...platforms.flatMap((p) => measurePaint(el, p, 0, 16, true))];
  return { el, words, platforms, solids };
};
const specOf = (m: RuleMaterialName | RuleMaterialSpec): RuleMaterialSpec => (typeof m === "string" ? RULE_MATERIAL.materials[m] : m);
const flawless = (m: RuleMaterialName): RuleMaterialSpec => ({ ...RULE_MATERIAL.materials[m], flaw: 0 });
const ALL = { top: 2, right: 2, bottom: 2, left: 2 };
const layerOf = (w: LiveWord) => (isSidePaint(w.source) ? w.source.layer : "?");

/** Jay's kick (sim impacts.ts kickRecord) into the middle of the frame's left side, from the left. */
const kickLeft: StrikeRecord = { from: { x: BOX.x - 20, y: BOX.y + BOX.h / 2 }, to: { x: BOX.x + 2, y: BOX.y + BOX.h / 2 },
  v: { x: T.kickSpeed, y: -T.kickLift * T.kickSpeed }, mass: T.kickMass, half: { x: 0, y: 8 } };
/** What a strike does to a frame of `made`: cuts by side, hinges, and which sides are still held by the page. */
const outcome = (w: Widths, made: RuleMaterialName | RuleMaterialSpec, strike: StrikeRecord = kickLeft) => {
  const { words, platforms, solids } = measured(w);
  const level = buildLevel({ platforms, solids, width: 2000, height: 1000, contentEmPx: 16 });
  const physics = createPhysics({ level, physics: DEFAULT_PROP_PHYSICS, gravityPx: 2400, rng: seededRng(1), pieces: T });
  const { atoms, assembly } = matterOf(words, DEFAULT_PROP_PHYSICS, T, specOf(made));
  expect(physics.addCompound(atoms, undefined, assembly)).not.toBeNull();
  const side = new Map(atoms.map((a, i) => [a.key, layerOf(words[i]!)]));
  physics.strike(strike, open);
  const cuts = physics.takeEvents().flatMap((e) => (e.kind === "cut" ? [[side.get(e.a), side.get(e.b)].sort().join("-")] : []));
  const hinges = physics.compounds().loose.flatMap((id) => { const h = physics.hinge(id); return h ? [side.get(h.atom)] : []; });
  return { words, atoms, cuts, hinges, compounds: physics.compounds() };
};

describe("B3: frames as matter", () => {
  it("a full frame is four sides of segments, one compound, bonded along its sides and at its four corners only", () => {
    const { words } = measured(ALL);
    const layers = words.map(layerOf);
    expect(layers.filter((l) => l === "top")).toHaveLength(ruleSegmentCount(BOX.w - 4));
    expect(layers.filter((l) => l === "left")).toHaveLength(ruleSegmentCount(BOX.h - 4));
    expect(new Set(layers)).toEqual(new Set(["top", "right", "bottom", "left"]));
    const { assembly, atoms } = matterOf(words, DEFAULT_PROP_PHYSICS, T, RULE_MATERIAL.materials.wood);
    const layerByKey = new Map(atoms.map((a, i) => [a.key, layers[i]]));
    const across = (assembly.bonds ?? []).map((b) => [layerByKey.get(b.a), layerByKey.get(b.b)].sort().join("-")).filter((k) => !/^(\w+)-\1$/.test(k));
    expect(across.sort()).toEqual(["left-top", "bottom-left", "bottom-right", "right-top"].sort());
    expect(across).not.toContain("bottom-top");
    // One material for the element, a group per side (the page holds each side).
    expect(new Set(atoms.map((a) => a.group)).size).toBe(4);
    // Thickness sets strength, as for rules.
    const thick = matterOf(measured({ top: 6, right: 6, bottom: 6, left: 6 }).words, DEFAULT_PROP_PHYSICS, T, RULE_MATERIAL.materials.wood);
    expect(thick.atoms[0]!.material!.attachmentFloorKg!).toBeGreaterThan(atoms[0]!.material!.attachmentFloorKg!);
  });

  it("one-sided and two-sided borders are segments too, and bond at their corner only when they meet", () => {
    expect(measured({ top: 0, right: 0, bottom: 0, left: 4 }).words.map(layerOf)).toEqual(Array(ruleSegmentCount(BOX.h)).fill("left"));
    const two = measured({ top: 2, right: 0, bottom: 0, left: 2 }).words;
    const { assembly, atoms } = matterOf(two, DEFAULT_PROP_PHYSICS, T, RULE_MATERIAL.materials.wood);
    const layerByKey = new Map(atoms.map((a, i) => [a.key, layerOf(two[i]!)]));
    expect((assembly.bonds ?? []).filter((b) => layerByKey.get(b.a) !== layerByKey.get(b.b))).toHaveLength(1);
    const apart = measured({ top: 2, right: 0, bottom: 2, left: 0 }).words;
    const parted = matterOf(apart, DEFAULT_PROP_PHYSICS, T, RULE_MATERIAL.materials.wood);
    const sideOf = new Map(parted.atoms.map((a, i) => [a.key, layerOf(apart[i]!)]));
    expect((parted.assembly.bonds ?? []).filter((b) => sideOf.get(b.a) !== sideOf.get(b.b))).toEqual([]);
  });

  for (const w of [{ top: 0, right: 0, bottom: 0, left: 2 }, { top: 2, right: 0, bottom: 0, left: 2 }, ALL]) {
    const name = w.top ? (w.right ? "a full frame" : "a two-sided border") : "a one-sided border";
    it(`${name} breaks where it's struck: the crack starts in the struck side, and the side across stays`, () => {
      const { cuts, compounds } = outcome(w, flawless("glass"));
      expect(cuts[0]).toBe("left-left");
      expect(cuts.filter((c) => c.includes("right"))).toEqual([]);
      if (w.right) expect(compounds.attached.length).toBeGreaterThan(0);
    });
  }

  it("breaks hold or hinge by material: wood and wire leave what broke off hanging, glass lets it fall clean", () => {
    const strong = { top: 2, right: 2, bottom: 2, left: 2 };
    const glass = outcome(strong, { ...flawless("glass"), crackCarry: 0 });
    const wood = outcome(strong, { ...flawless("glass"), crackCarry: 0, hinges: true });
    expect(RULE_MATERIAL.materials.wood.hinges && RULE_MATERIAL.materials.wire.hinges && !RULE_MATERIAL.materials.glass.hinges).toBe(true);
    expect(glass.cuts).toEqual(wood.cuts);
    expect(glass.hinges).toEqual([]);
    // The piece knocked out hangs at its break, one hinge per blow (sim: frame-graph.test.ts hangs a
    // frame at its corner the same way).
    expect(wood.hinges).toEqual(["left"]);
  });

  it("decorated, rounded, dashed or merged sides are refused: they stay page", () => {
    expect(measured(ALL, { borderLeftStyle: "dashed" }).words.map(layerOf)).not.toContain("left");
    expect(measured(ALL, { borderRadius: "4px" }).words).toEqual([]);
    expect(measured(ALL, { boxShadow: "0 1px 2px black" }).words).toEqual([]);
    expect(measured(ALL, { borderImageSource: "url(x.png)" }).words).toEqual([]);
    // A side painted apart from the rest (merged with another element's look): the whole frame stays page.
    expect(measured(ALL, { borderTopColor: "rgb(200, 0, 0)" }).words).toEqual([]);
    // A table cell's borders merge with its neighbours' (border-collapse): page.
    expect(measured(ALL, {}, true).words).toEqual([]);
  });
});
