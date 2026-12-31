// Group Q3 (physics audit of 2026-12-30, §6.4): the combined acceptance scene. A 96 kg four-letter
// projectile is thrown end-on into a Play row (two 32 kg crates and a rider) backed by stone,
// while Jay pushes the row the same way. One integrated run, inspected every tick, so the rulings
// (push chain, blocked push, carry and equal-energy throw, splits, capacity, planes) meet each other.
import { describe, expect, it } from "vitest";
import { seededRng } from "@webwiz/protocol";
import type { JayMatter, PiecePhysics, PropPhysics } from "@webwiz/content";
import { FIXED_DT, createPhysics, createWorld, defaultMatterMaterial, jayBodyOf, loadOf, step, throwFactor, type FractureGate } from "../src/index.js";
import { TUNING as T, level } from "./support/movement.js";

// The tests' own tuning. Crates are dense so 32 kg is a small box; the projectile's letters are a dense material.
const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 15 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 0, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const PIECES: PiecePhysics = { maxPieces: 400, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720,
  neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6, maxSpinRadS: 8 };
const JAY: JayMatter = { jayMassKg: 70, pushMassKg: 32, strainFactor: 3, supportSpeed: 30, hitImpulse: 200, pushGraceSteps: 6, carryRunFloor: 0.6, carryJumpFloor: 0.75 };
const FULL_SPEED_KG = 32; // THROW.fullSpeedKg
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
// Weakly attached to the page, so gentle strikes free the run whole; its cohesion scales with its mass.
const STONE = { ...defaultMatterMaterial(PROPS, PIECES), density: 30, attachmentSpeed: 10 };
const FLOOR = 500, CRATE = { w: 30, h: 2184.5 / 30 }; // 32 kg at density 15
const LETTER = { w: 41, h: 20 }; // four of them, 96 kg at density 30
/** Ruling 4's bound, px: Planck's contact skin (0.5 px) plus 0.5 px. */
const BOUND = 1;

type Variant = { dir: 1 | -1; reversed?: boolean; budget?: number; dormancy?: boolean; nearWall?: boolean };

const scene = (seed: number, v: Variant) => {
  const { dir } = v;
  const rng = seededRng(seed);
  const W = 1600, face = dir > 0 ? 1100 : 500; // the wall's near face
  const solids = v.nearWall ? [] : [{ x: dir > 0 ? face : face - 20, y: 0, w: 20, h: FLOOR, blockId: 1 }];
  const lv = level({ width: W, height: 1000, platforms: [{ x0: 0, x1: W, y: FLOOR, blockId: 0, charStart: 0, charEnd: 9, kind: "line" }], solids });
  const p = createPhysics({ level: lv, physics: PROPS, gravityPx: T.gravity, rng: seededRng(seed), pieces: PIECES, jay: JAY, maxSlopeDeg: T.maxSlopeDeg });
  const off = () => (rng() - 0.5) * 2;
  // The row: crate A against the wall, crate B behind it, a rider on B.
  const ax = face - dir * (CRATE.w / 2 + 0.5 + Math.abs(off())), bx = ax - dir * (CRATE.w + 1 + Math.abs(off()));
  const make = [
    () => p.addProp({ kind: "crate", x: ax, y: FLOOR - CRATE.h / 2, ...CRATE })!,
    () => p.addProp({ kind: "crate", x: bx, y: FLOOR - CRATE.h / 2, ...CRATE })!,
    () => p.addProp({ kind: "crate", x: bx + off(), y: FLOOR - CRATE.h - 6, w: 20, h: 10 })!,
  ];
  const made = (v.reversed ? [...make].reverse() : make).map((f) => f());
  const [a, b, rider] = v.reversed ? [...made].reverse() : made;
  for (const id of [a!, b!, rider!]) { const q = p.prop(id); p.placeProp(id, q.x, q.y); }
  // A carried prop held where the wall would be: Near, so it never blocks Play (the negative control).
  const held = v.nearWall ? p.addProp({ kind: "crate", x: face + dir * 10, y: FLOOR - 40, w: 20, h: 80 }) : null;
  const keys = [0, 1, 2, 3].map((i) => `q${i}`);
  /** The projectile: four letters freed as one loose compound, mass frozen at 96 kg, in the air where it's thrown from. */
  const projectile = (x0: number, y: number): number => {
    const id = p.addCompound(keys.map((key, i) => ({ key, x: x0 + dir * (i - 1.5) * LETTER.w, y, ...LETTER, material: STONE })))!;
    for (const [i] of keys.entries()) {
      const x = x0 + dir * (i - 1.5) * LETTER.w;
      p.strike({ from: { x, y: y - 30 }, to: { x, y }, v: { x: 0, y: 300 }, mass: 1 }, open);
    }
    p.takeEvents();
    if (!p.compounds().loose.includes(id) || p.atoms(id).length !== 4) throw new Error("setup: the projectile isn't one loose compound");
    p.placeProp(id, p.prop(id).x, p.prop(id).y, (rng() - 0.5) * 0.3); // seeded tilt
    return id;
  };
  const world = createWorld(lv, T, { x: face - dir * 260 - (dir > 0 ? T.wizardWidth : 0), y: FLOOR - T.wizardHeight });
  world.matter = JAY;
  return { p, world, face, a: a!, b: b!, rider: rider!, held, projectile, keys };
};

const depthInto = (q: { x: number; w: number; h: number; angle: number }, face: number, dir: 1 | -1) => {
  const half = (Math.abs(Math.cos(q.angle)) * q.w + Math.abs(Math.sin(q.angle)) * q.h) / 2;
  return dir > 0 ? q.x + half - face : face - (q.x - half);
};

/** One run: the trace (for determinism) and every violation the ticks show. */
const play = (seed: number, v: Variant) => {
  const s = scene(seed, v);
  const { p, world, face } = s;
  const { dir } = v;
  const gate: FractureGate = v.budget === undefined ? open : { admissible: { has: () => true }, budget: { bodies: v.budget, atoms: Infinity } };
  const bad: unknown[] = [];
  const trace: number[] = [];
  const atoms0 = new Set(s.keys);
  const letters = () => p.compounds().loose.flatMap((id) => p.atoms(id).map((a) => a.key)).filter((k) => atoms0.has(k));
  let proj: number | null = null, splits = 0, stoppedAt: number | null = null, creep = 0, wasBlocked = false, lastX = s.world.wizard.x;
  for (let i = 0; i < 150; i++) {
    // Jay walks the row toward the wall; at step 50 the projectile goes, at equal energy for 96 kg.
    if (i === 50) {
      proj = s.projectile(face - dir * 220, FLOOR - CRATE.h - 2); // end-on at the row's top: the rider, then the crates' upper edges, over Jay's head
      const mass = p.mass(proj);
      const k = throwFactor(mass, FULL_SPEED_KG);
      const u = { x: dir * 1300, y: -150 }; // the throw asked for, px/s
      expect(p.throwProp(proj, u.x * k, u.y * k)).toBe(true);
      // (2) Equal translational energy with a 32 kg throw at full speed.
      const q = p.prop(proj);
      const energy = 0.5 * mass * (q.vx ** 2 + q.vy ** 2), full = 0.5 * FULL_SPEED_KG * (u.x ** 2 + u.y ** 2);
      if (Math.abs(mass - 96) > 1 || Math.abs(energy / full - 1) > 0.01) bad.push({ i, mass, energy, full });
    }
    p.setJay(jayBodyOf(world.wizard));
    p.bear(loadOf(world, JAY.jayMassKg));
    p.step(gate);
    world.surfaces = p.surfaces();
    world.contacts = p.jayContacts();
    step(world, i === 0 ? [{ t: "move", x: dir }] : [], FIXED_DT);
    // (5) Planes: one plane each, no contact across planes.
    const pv = p.planeViolations(), cross = p.crossPlaneContacts();
    if (pv.length || cross.length) bad.push({ i, pv, cross });
    // (5) Stone: no turned box of the row or the projectile's letters past the wall's face.
    if (!v.nearWall) {
      for (const id of [s.a, s.b, s.rider]) { const q = p.prop(id); if (q.plane === "play" && q.y < FLOOR && depthInto(q, face, dir) > BOUND) bad.push({ i, id, depth: depthInto(q, face, dir) }); }
      for (const id of p.compounds().loose) for (const a of p.atoms(id)) if (a.y < FLOOR && depthInto(a, face, dir) > BOUND) bad.push({ i, atom: a.key, depth: depthInto(a, face, dir) });
    }
    // (6) Matter: every letter exactly once, at most one split per compound this step.
    const now = letters();
    if (proj !== null && (now.length !== atoms0.size || new Set(now).size !== now.length)) bad.push({ i, atoms: now });
    const ev = p.takeEvents();
    const parents = ev.filter((e) => e.kind === "split").map((e) => (e as { from: number }).from);
    splits += parents.length;
    if (new Set(parents).size !== parents.length || parents.length > (v.budget ?? Infinity)) bad.push({ i, parents });
    // (3) Jay: the row gets blocked (ruling 4), and the step after a blocked contact he goes no further than one step's walk.
    const w = world.wizard;
    if (wasBlocked) creep = Math.max(creep, dir * (w.x - lastX));
    wasBlocked = world.contacts.some((c) => c.blocked === true);
    // Measured, not geometric (ruling 5): a blocked contact carries no impulse between him and the row.
    for (const c of world.contacts) if (c.blocked && c.impulse !== 0) bad.push({ i, blockedImpulse: c.impulse });
    if (wasBlocked) stoppedAt ??= w.x;
    lastX = w.x;
    trace.push(w.x, w.y, ...[s.a, s.b, s.rider].flatMap((id) => { const q = p.prop(id); return [q.x, q.y, q.angle]; }));
  }
  if (!v.nearWall && (stoppedAt === null || creep > T.walkSpeed * FIXED_DT + BOUND)) bad.push({ stopped: stoppedAt !== null, creep });
  // (7) Capacity: with no room for a body, nothing split; with room, the impact did split it (the scene bites).
  if (v.budget === 0 ? splits > 0 : splits === 0) bad.push({ splits, budget: v.budget });
  if (proj === null) bad.push({ thrown: false });
  return { bad, trace, splits, s };
};

describe("Q3: heavy throw into a pushed row backed by a wall (audit §6.4)", () => {
  const variants: [string, Variant][] = [
    ["pushing right", { dir: 1 }],
    ["pushing left (mirrored)", { dir: -1 }],
    ["reversed insertion order", { dir: 1, reversed: true }],
    ["one extra body fits", { dir: 1, budget: 1 }],
    ["no extra body fits", { dir: 1, budget: 0 }],
  ];
  // Seeds 1 to 8, and seed 11 (followup triage, ruling 5; its mirror is the mirrored variant's).
  const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 11];
  for (const [name, v] of variants) {
    it(`${name}: no stone penetration, one plane each, every letter once, Jay stops (seeds 1 to 8 and 11)`, () => {
      const bad: unknown[] = [];
      for (const seed of SEEDS) {
        const r = play(seed, v);
        if (r.bad.length) bad.push({ seed, first: r.bad.slice(0, 3) });
      }
      expect(bad).toEqual([]);
    });
  }
  it("the same commands at the same ticks give the same trace (seed 3)", () => {
    expect(play(3, { dir: 1 }).trace).toEqual(play(3, { dir: 1 }).trace);
  });
  it("negative control: a prop in Near where the wall was doesn't hold the Play row", () => {
    const r = play(2, { dir: 1, nearWall: true });
    expect(r.bad).toEqual([]);
    const { p, a, face } = r.s;
    expect(p.prop(a).x - CRATE.w / 2).toBeGreaterThan(face); // the row went on past where the wall would be
  });
});
