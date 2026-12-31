// ADR-030 as amended 2026-12-29 (the architect, option A): a word hanging by its hinge (P2 B2)
// goes dormant like any body once its swing has stopped, and wakes hanging from the same point,
// at the same angle, with its stops and strength. D10–D13.
import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { DEFAULT_DORMANCY, FIXED_DT, createPhysics, type FractureGate, type NewAtom, type StrikeRecord } from "../src/index.js";
import { level } from "./support/movement.js";

const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const LIMIT = (170 * Math.PI) / 180;
const HINGED: PiecePhysics = { maxPieces: 200, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720,
  neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6, maxSpinRadS: 8,
  weldBreaksTo: "hinge", hingeFriction: 0.03, hingeLimit: LIMIT };
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const G = 2400, LINE = 400, KEYS = ["a", "b", "c", "d", "e", "f"];
const steps = (ms: number) => Math.ceil(ms / 1000 / FIXED_DT);
const fromRight: StrikeRecord = { from: { x: 375, y: LINE + 9 }, to: { x: 354, y: LINE + 9 }, v: { x: -700, y: 0 }, mass: 1 };

/** A six-letter word from x 300 to 360 on a line, kicked from the right: it hangs by "a" at (300, 409). */
const hanging = (pieces: PiecePhysics = HINGED, lineX1 = 900) => {
  const lv = level({ width: 1000, height: 1000, platforms: [{ x0: 100, x1: lineX1, y: LINE, blockId: 0, charStart: 0, charEnd: 6, kind: "line" }] });
  const p = createPhysics({ level: lv, physics: PROPS, gravityPx: G, rng: seededRng(1), pieces });
  p.addCompound(KEYS.map((key, i): NewAtom => ({ key, x: 305 + i * 10, y: LINE + 9, w: 10, h: 18, group: "w" })));
  p.strike(fromRight, open);
  const [id] = p.compounds().loose.filter((q) => p.hinge(q));
  expect(id, "it hangs").toBeDefined();
  return { p, id: id! };
};
type P = ReturnType<typeof hanging>["p"];
/** The record keeps a hinge in 32-bit floats (ADR-030's typed arrays): the same hinge, to within that. */
const sameHinge = (got: ReturnType<P["hinge"]>, want: NonNullable<ReturnType<P["hinge"]>>) => {
  expect(got).not.toBeNull();
  expect(Math.hypot(got!.x - want.x, got!.y - want.y), "pivot").toBeLessThan(0.5);
  expect(got!.atom).toBe(want.atom);
  for (const k of ["angle0", "limit", "strength"] as const) expect(got![k], k).toBeCloseTo(want[k]!, 4);
};
/** Run until it has swung to rest (asleep), at most ten seconds. */
const settle = (p: P, id: number) => {
  for (let i = 0; i < 600 && p.prop(id).mode !== "resting"; i++) p.step(open);
  expect(p.prop(id).mode, "swung to rest").toBe("resting");
};
const atomsOf = (p: P, id: number) => p.atoms(id).map((a) => ({ key: a.key, x: a.x, y: a.y })).sort((a, b) => (a.key < b.key ? -1 : 1));
const deg = (r: number) => (r * 180) / Math.PI;

describe("ADR-030 amended: hanging words go dormant", () => {
  it("D10: left alone, a hanging word goes dormant once its swing stops: one body fewer, its atoms drawn where they were, still on its hinge", () => {
    const { p, id } = hanging();
    p.setDormancy(DEFAULT_DORMANCY);
    settle(p, id);
    const bodies = p.propCount(), drawn = atomsOf(p, id), hinge = p.hinge(id)!;
    p.takeEvents();
    for (let i = 0; i < steps(DEFAULT_DORMANCY.dormantAfterMs) + 2; i++) p.step(open);
    expect(p.dormant().flatMap((i) => i.compounds)).toEqual([id]);
    expect(p.takeEvents().filter((e) => e.kind === "dormant")).toHaveLength(1);
    expect(p.propCount()).toBe(bodies - 1);
    expect(p.census().joints, "its joint goes with its body").toBe(0);
    for (const [a, b] of atomsOf(p, id).map((q, i) => [q, drawn[i]!] as const)) expect(Math.hypot(a.x - b.x, a.y - b.y), a.key).toBeLessThan(0.5);
    // Dormant, it still hangs: the record keeps its hinge.
    sameHinge(p.hinge(id), hinge);
  });

  it("D11: it wakes hanging from the same pivot at the same angle, with no pop, its stops and its strength", () => {
    const { p, id } = hanging();
    p.setDormancy(DEFAULT_DORMANCY);
    settle(p, id);
    const hinge = p.hinge(id)!, pose = p.prop(id);
    for (let i = 0; i < steps(DEFAULT_DORMANCY.dormantAfterMs) + 2; i++) p.step(open);
    expect(p.dormant()).toHaveLength(1);
    p.setDormancy(null); // so it stays awake to be measured
    expect(p.wakeIn({ x: 280, y: LINE - 10, w: 100, h: 100 })).toEqual([id]);
    sameHinge(p.hinge(id), hinge);
    expect(p.census().joints, "on its hinge again").toBe(1);
    let fastest = 0;
    for (let i = 0; i < 10; i++) { p.step(open); const q = p.prop(id); fastest = Math.max(fastest, Math.hypot(q.vx, q.vy)); }
    expect(fastest, "no pop (D3's bound)").toBeLessThan(0.01 * 32);
    expect(Math.abs(deg(p.prop(id).angle - pose.angle))).toBeLessThan(0.5);
    // Still hanging after a second: the pivot holds, the word is where it was.
    for (let i = 0; i < 60; i++) p.step(open);
    expect(p.hinge(id)).not.toBeNull();
    const now = p.prop(id);
    expect(Math.hypot(now.x - pose.x, now.y - pose.y)).toBeLessThan(0.5);
    // The stop still holds: let go past it, above the line, it turns no further than its limit.
    p.placeProp(id, hinge.x + 30 * Math.cos(-(LIMIT - 0.05)), hinge.y + 30 * Math.sin(-(LIMIT - 0.05)), -(LIMIT - 0.05));
    let most = 0;
    for (let i = 0; i < 240; i++) { p.step(open); if (!p.hinge(id)) break; most = Math.max(most, Math.abs(p.prop(id).angle - hinge.angle0)); }
    expect(p.hinge(id)).not.toBeNull();
    expect(most).toBeLessThan(LIMIT + 0.05);
  });

  it("D12: a word resting on a hanging word goes dormant with it and wakes after it, in support order", () => {
    // A stiff hinge (friction past its own weight's turn, and a word's more) holds the hanging word out
    // level, a shelf from its pivot; a word lies on it. The line it hung from ends at the pivot, so the
    // word on the shelf rests on the shelf alone.
    const { p, id } = hanging({ ...HINGED, hingeFriction: 4 }, 300);
    for (let i = 0; i < 30; i++) p.step(open);
    // A one-letter word, made in the air out of the way and freed whole, then put on the shelf.
    const top = p.addCompound([{ key: "z", x: 700, y: 200, w: 12, h: 12, group: "z" }])!;
    p.strike({ from: { x: 720, y: 200 }, to: { x: 705, y: 200 }, v: { x: -700, y: 0 }, mass: 1 }, open);
    expect(p.compounds().loose).toContain(top);
    const shelf = p.prop(id);
    p.placeProp(top, shelf.x, shelf.y - 9 - 6 - 1);
    p.setDormancy(DEFAULT_DORMANCY);
    for (let i = 0; i < 600 && p.dormant().length === 0; i++) p.step(open);
    expect(p.dormant().map((i) => [...i.compounds].sort((a, b) => a - b)), "one island: the shelf and the word on it").toEqual([[id, top].sort((a, b) => a - b)]);
    const at = { word: p.prop(id), top: p.prop(top) };
    p.setDormancy(null);
    expect(p.wakeIn({ x: 280, y: LINE - 40, w: 120, h: 120 }), "bottom up: the hanging word, then what rests on it").toEqual([id, top]);
    for (let i = 0; i < 60; i++) p.step(open);
    expect(p.hinge(id)).not.toBeNull();
    for (const [q, was] of [[p.prop(id), at.word], [p.prop(top), at.top]] as const) expect(Math.hypot(q.x - was.x, q.y - was.y)).toBeLessThan(1);
  });

  it("D13: at a cap, a dormant hanging word is reclaimed like any dormant island, and restores whole", () => {
    const { p, id } = hanging();
    p.setDormancy(DEFAULT_DORMANCY);
    settle(p, id);
    for (let i = 0; i < steps(DEFAULT_DORMANCY.dormantAfterMs) + 2; i++) p.step(open);
    const [island] = p.dormant();
    expect(island?.compounds).toEqual([id]);
    expect(p.dormantReclaimOrder()).toEqual([island!.id]);
    expect(p.dormantAtoms()).toBe(KEYS.length);
    // The host restores the ids it is given (L8): every atom of the word, in one compound.
    expect(p.dropDormant(island!.id)).toEqual([id]);
    expect(p.dormantAtoms()).toBe(0);
    expect(p.hinge(id), "no hinge left behind").toBeNull();
    expect(p.census().joints).toBe(0);
  });
});
