import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics, installGlove, PX_PER_M, type FractureGate, type NewAtom } from "../src/index.js";
import { defaultMatterMaterial } from "../src/matter.js";

// The glove's cut (G3; architect's ruling, 2026-12-27): a stroke is a blade load above bond
// strength on each bond it crosses, through the normal fracture path. By L3 the halves stay
// attached; a glove pull peels one off once the joint's capped force beats its attachment.
// Text only; healing and limits as usual.
const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 },
  friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 30, hitSpeedMin: 150 };
const PIECES: PiecePhysics = { maxPieces: 60, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450,
  minAreaPx2: 720, neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7,
  strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6 };
const G = 2200, LINE = 500, LW = 10, LH = 18;
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const scene = (maxDynamicProps = PROPS.maxDynamicProps) => {
  const level = buildLevel({ platforms: [{ x0: 0, x1: 1000, y: LINE, blockId: 0, charStart: 0, charEnd: 10, kind: "line" }], solids: [], width: 1000, height: 1000, contentEmPx: 16 });
  const p = createPhysics({ level, physics: { ...PROPS, maxDynamicProps }, gravityPx: G, rng: seededRng(5), pieces: PIECES, glove: installGlove });
  const material = defaultMatterMaterial(PROPS, PIECES);
  /** A word of `n` letters on the line, its left edge at x: one group, attached. */
  const word = (x: number, n: number, name = "w"): number => {
    const atoms: NewAtom[] = Array.from({ length: n }, (_, i) => ({ key: `${name}${i}`, x: x + i * LW + LW / 2, y: LINE - LH / 2, w: LW, h: LH, material, group: name }));
    return p.addCompound(atoms)!;
  };
  const run = (k: number) => { for (let i = 0; i < k; i++) p.step(open); };
  return { p, word, run };
};
/** A stroke straight down between letters i and i + 1 of a word whose left edge is at x. */
const between = (x: number, i: number) => [{ x: x + (i + 1) * LW, y: LINE - LH - 20 }, { x: x + (i + 1) * LW, y: LINE + 4 }];
/** A light blow from above frees a word of four whole (its attachment goes, its bonds hold). */
const free = (p: ReturnType<typeof scene>["p"]) => p.strike({ from: { x: 125, y: LINE - LH - 30 }, to: { x: 125, y: LINE - LH / 2 }, v: { x: 0, y: 450 }, mass: 1 }, open);
const atomsOf = (p: ReturnType<typeof scene>["p"], id: number) => p.atoms(id).map((a) => a.key).sort();

describe("the glove's cut (G3)", () => {
  it("a stroke between two letters cuts that bond and no other; both halves stay attached, in place (L3)", () => {
    const { p, word } = scene();
    const id = word(100, 5);
    const before = p.atoms(id).map((a) => ({ key: a.key, x: a.x, y: a.y }));
    p.takeEvents();
    const r = p.glove!.cut(between(100, 1), open);
    expect(r).toEqual({ cut: 1, refused: false });
    const c = p.compounds();
    expect(c.loose).toEqual([]);
    expect(c.attached).toHaveLength(2);
    const halves = c.attached.map((k) => atomsOf(p, k)).sort((a, b) => a.length - b.length);
    expect(halves).toEqual([["w0", "w1"], ["w2", "w3", "w4"]]);
    expect(p.takeEvents().filter((e) => e.kind === "cut")).toEqual([{ kind: "cut", a: "w1", b: "w2" }]);
    const after = c.attached.flatMap((k) => p.atoms(k).map((a) => ({ key: a.key, x: a.x, y: a.y }))).sort((a, b) => (a.key < b.key ? -1 : 1));
    expect(after).toEqual(before);
  });

  it("one stroke across a whole word cuts every bond it crosses; a stroke that crosses none cuts nothing", () => {
    const { p, word } = scene();
    word(100, 5);
    expect(p.glove!.cut([{ x: 90, y: LINE - LH - 40 }, { x: 300, y: LINE - LH - 40 }], open)).toEqual({ cut: 0, refused: false }); // above it
    expect(p.compounds().attached).toHaveLength(1);
    // A zigzag down and up through the word, across each gap between letters: four bonds.
    const zig = [107, 113, 123, 133, 143].map((x, i) => ({ x, y: i % 2 ? LINE + 10 : LINE - LH - 10 }));
    expect(p.glove!.cut(zig, open).cut).toBe(4);
    expect(p.compounds().attached).toHaveLength(5);
  });

  it("a stroke across a loose word splits its body: two bodies, each with the velocity it had there", () => {
    const { p, word, run } = scene();
    const id = word(100, 4);
    free(p);
    expect(p.compounds().loose).toContain(id);
    run(3);
    const s = p.prop(id);
    const r = p.glove!.cut([{ x: s.x, y: s.y - 40 }, { x: s.x, y: s.y + 40 }], open);
    expect(r.cut).toBe(1);
    const loose = p.compounds().loose;
    expect(loose).toHaveLength(2);
    for (const k of loose) expect(Math.hypot(p.prop(k).vx - s.vx, p.prop(k).vy - s.vy)).toBeLessThan(60);
  });

  it("refused when the pieces it would free have no room (the drawn-props cap or the budget): nothing changes", () => {
    const { p, word, run } = scene();
    const id = word(100, 4);
    free(p);
    expect(p.compounds().loose).toEqual([id]);
    run(60);
    const s = p.prop(id);
    const full: FractureGate = { admissible: { has: () => true }, budget: { bodies: 0, atoms: Infinity } };
    expect(p.glove!.cut([{ x: s.x, y: s.y - 40 }, { x: s.x, y: s.y + 40 }], full)).toEqual({ cut: 0, refused: true });
    expect(p.compounds().loose).toEqual([id]);
    expect(p.bonds(id)).toHaveLength(3);
  });

  it("text only: a stroke across an image cuts nothing", () => {
    const { p, run } = scene();
    const img = p.addProp({ kind: "image", x: 300, y: LINE - 40, w: 80, h: 80 })!;
    p.placeProp(img, 300, LINE - 40);
    run(30);
    expect(p.glove!.cut([{ x: 300, y: LINE - 120 }, { x: 300, y: LINE + 10 }], open)).toEqual({ cut: 0, refused: false });
    expect(p.propCount()).toBe(1);
  });
});

describe("the glove's peel (G3)", () => {
  const force = (kg: number) => kg * (G / PX_PER_M) * 1.25;
  it("a gentle pull on an attached half doesn't take it; a hard one peels it, and the glove then holds it", () => {
    const { p, word, run } = scene();
    word(100, 5);
    p.glove!.cut(between(100, 1), open);
    const half = p.compounds().attached.find((k) => p.atoms(k).length === 2)!;
    expect(p.glove!.tug(105, LINE - LH / 2, force(96))).toBe(true);
    p.glove!.target(107, LINE - LH / 2 - 2); // a nudge
    run(30);
    expect(p.compounds().attached).toContain(half);
    expect(p.glove!.held()).toBeNull();
    p.glove!.target(105, LINE - 200); // a real pull
    run(30);
    expect(p.compounds().loose).toContain(half);
    expect(p.glove!.held()).toBe(half);
    run(60);
    expect(p.prop(half).y).toBeLessThan(LINE - 100); // it follows the glove
    expect(p.compounds().attached).toHaveLength(1); // the other half stays on the page
  });

  it("a tug follows its letter by key: the zone rebuilding the half under a new id doesn't drop the pull", () => {
    const { p, word, run } = scene();
    const id = word(100, 2, "v");
    expect(p.glove!.tug(105, LINE - LH / 2, force(96))).toBe(true);
    p.removeCompound(id); // a zone read: the same words, a new compound
    const material = defaultMatterMaterial(PROPS, PIECES);
    const again = p.addCompound([0, 1].map((i) => ({ key: `v${i}`, x: 100 + i * LW + LW / 2, y: LINE - LH / 2, w: LW, h: LH, material, group: "v" })))!;
    expect(again).not.toBe(id);
    p.glove!.target(105, LINE - 200);
    run(30);
    expect(p.glove!.held()).not.toBeNull();
  });

  it("a pull too weak for its attachment never peels it, however far", () => {
    const { p, word, run } = scene();
    word(100, 5);
    expect(p.glove!.tug(105, LINE - LH / 2, 1)).toBe(true);
    p.glove!.target(105, LINE - 300);
    run(60);
    expect(p.compounds().loose).toEqual([]);
    p.glove!.release();
    expect(p.glove!.tug(900, 100, force(96))).toBe(false); // nothing attached there
  });
});
