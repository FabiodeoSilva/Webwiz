// The architect on #305 (back-forward:126): an overloaded hinge gives way. A hinged word that
// another dynamic body overlaps past the solver's tolerance (3 linear slops, 0.48 px) for
// hingeYieldSteps steps in a row, while the hinge is at its limit or carrying that load, comes off
// its hinge through the normal break path. Without it a picture lying inside a hanging word kept
// Planck's position check failing for good, and the pile never slept.
import { describe, expect, it } from "vitest";
import { seededRng } from "@webwiz/protocol";
import { PAGE, createPhysics, type FractureGate, type NewAtom, type StrikeRecord } from "../src/index.js";
import { level } from "./support/movement.js";

// The shipped values, as the game passes them in (sim imports content for types only, so at run time).
const { DEFAULT_PROP_PHYSICS, DEFAULT_TUNING, LETTER_PIECE_PHYSICS } = await import("@webwiz/content");

const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const W = 1200;
const LINE = 400;
const STEPS = 1500;
/** A stop of about 17°: the peeled word stands out from the line's end as a shelf, at its limit. */
const LIMIT = 0.3;

type Scene = { size: number; ledgeDy: number; overlap: number; ledgeX: number; mirror?: boolean; yieldSteps?: number; block?: { x: number; y: number; w: number; h: number } };

/**
 * One word peeled off a line's end by a blow, left hanging from the line by a hinge; a picture laid
 * with `overlap` px of its edge on the word and the rest on a ledge `ledgeDy` px below the line.
 * `mirror` reflects the whole scene about x = W/2.
 */
const run = (s: Scene) => {
  const X = (x: number) => (s.mirror ? W - x : x);
  const solids = [{ x: s.mirror ? W - s.ledgeX - 600 : s.ledgeX, y: LINE + s.ledgeDy, w: 600, h: 50, blockId: 1 }, ...(s.block ? [{ ...s.block, blockId: 2 }] : [])];
  const lv = level({ width: W, height: W, platforms: [{ x0: X(s.mirror ? 300 : 100), x1: X(s.mirror ? 100 : 300), y: LINE, blockId: 0, charStart: 0, charEnd: 1, kind: "line" }], solids });
  const p = createPhysics({ level: lv, physics: DEFAULT_PROP_PHYSICS, gravityPx: DEFAULT_TUNING.gravity, rng: seededRng(1), pieces: { ...LETTER_PIECE_PHYSICS, hingeLimit: LIMIT, ...(s.yieldSteps === undefined ? {} : { hingeYieldSteps: s.yieldSteps }) } });
  p.addCompound([{ key: "a", x: X(305), y: LINE + 9, w: 10, h: 18, group: "w" } as NewAtom]);
  p.strike({ from: { x: X(325), y: LINE + 9 }, to: { x: X(304), y: LINE + 9 }, v: { x: s.mirror ? 700 : -700, y: 0 }, mass: 1 } as StrikeRecord, open);
  const word = p.compounds().loose[0]!;
  const hinge = p.hinge(word);
  expect(hinge, "the blow leaves the word on a hinge").not.toBeNull();
  p.takeEvents();
  const img = s.size > 0 ? p.addProp({ kind: "image", x: X(310 - s.overlap + s.size / 2), y: LINE - s.size / 2 - 0.2, w: s.size, h: s.size }) : null;
  if (img !== null) {
    p.placeProp(img, X(310 - s.overlap + s.size / 2), LINE - s.size / 2 - 0.2, 0);
    p.throwProp(img, 0, 0);
  }
  let gone = -1;
  let slept = -1;
  const cuts: unknown[] = [];
  for (let t = 0; t < STEPS; t++) {
    p.step(open);
    cuts.push(...p.takeEvents().filter((e) => e.kind === "cut"));
    if (gone < 0 && !p.hinge(word)) gone = t;
    if (slept < 0 && p.prop(word).mode === "resting" && (img === null || p.prop(img).mode === "resting")) slept = t;
    if (slept >= 0) break;
  }
  return { gone, slept, cuts, atom: hinge!.atom, picture: img === null ? null : p.prop(img) };
};

/** The page's scene: a heavy picture half on the shelf word, the ledge 2 px below the line. */
const HEAVY = { size: 252, ledgeDy: 2, overlap: 6, ledgeX: 380 } as const;
/** A light picture resting on the word within the solver's tolerance. */
const LIGHT = { size: 48, ledgeDy: 0, overlap: 24, ledgeX: 330 } as const;

describe("an overloaded hinge gives way (#305)", () => {
  it("the shipped letters yield after 15 steps", () => {
    expect(LETTER_PIECE_PHYSICS.hingeYieldSteps).toBe(15);
  });

  it("a heavy picture lying inside a hanging word: the hinge yields after 15 deep steps, by the cut event, and the pile sleeps", () => {
    const r = run(HEAVY);
    expect(r.gone).toBeGreaterThan(0);
    // The count, not the moment: yielding on the first deep step comes exactly 14 steps sooner.
    expect(r.gone - run({ ...HEAVY, yieldSteps: 1 }).gone).toBe(14);
    expect(r.cuts).toEqual([{ kind: "cut", a: r.atom, b: PAGE }]);
    expect(r.slept).toBeGreaterThan(r.gone);
    expect(r.slept).toBeLessThan(200);
  });

  it("plant: with no yield the same pile never sleeps", () => {
    const r = run({ ...HEAVY, yieldSteps: 0 });
    expect(r.gone).toBe(-1);
    expect(r.slept).toBe(-1);
  });

  it("a light word holding a light picture within tolerance keeps its hinge, even at one step", () => {
    for (const yieldSteps of [undefined, 1]) {
      const r = run({ ...LIGHT, ...(yieldSteps === undefined ? {} : { yieldSteps }) });
      expect(r.gone).toBe(-1);
      expect(r.cuts).toEqual([]);
      expect(r.slept).toBeGreaterThan(0);
    }
  });

  it("mirroring mirrors it", () => {
    const a = run(HEAVY);
    const b = run({ ...HEAVY, mirror: true });
    expect(b.gone).toBeGreaterThan(0);
    expect(b.gone - run({ ...HEAVY, mirror: true, yieldSteps: 1 }).gone).toBe(14);
    expect(b.slept).toBeGreaterThan(b.gone);
    expect(b.slept).toBeLessThan(200);
    expect(run({ ...HEAVY, mirror: true, yieldSteps: 0 }).slept).toBe(-1);
    // Planck is not mirror-exact (contact order), so the picture comes to rest within a few px of the mirror.
    expect(Math.abs(W - b.picture!.x - a.picture!.x)).toBeLessThan(6);
    expect(Math.abs(b.picture!.y - a.picture!.y)).toBeLessThan(1);
    const l = run({ ...LIGHT, mirror: true, yieldSteps: 1 });
    expect(l.gone).toBe(-1);
    expect(l.slept).toBeGreaterThan(0);
  });

  it("static matter alone never triggers it: a word pressed about 3 px into a block at its limit keeps its hinge", () => {
    const r = run({ size: 0, ledgeDy: 40, overlap: 0, ledgeX: 600, block: { x: 304, y: 415, w: 30, h: 10 }, yieldSteps: 1 });
    expect(r.gone).toBe(-1);
    expect(r.cuts).toEqual([]);
  });
});
