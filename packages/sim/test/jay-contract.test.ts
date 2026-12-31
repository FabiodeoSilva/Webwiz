// ADR-029 (Jay meets matter): the controller–solver contract, tests T1 and T3–T8, written
// before the contract. Jay is one kinematic body in Planck; the controller keeps his motion
// and reads the solver's report of his contacts one step later (decision 3).
import { describe, expect, it } from "vitest";
import { seededRng, type Command } from "@webwiz/protocol";
import type { JayMatter, PiecePhysics, PropKind, PropPhysics } from "@webwiz/content";
import { FIXED_DT, GROUND_KICK, createMelee, createPhysics, defaultMatterMaterial, type FractureGate, kickRecord, type MatterMaterial, type Melee, type PieceEvent, type StrikeRecord, createWorld, groundOf, jayBodyOf, loadOf, onGround, step, type StepEvent } from "../src/index.js";
import { TUNING, level } from "./support/movement.js";

const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 0, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
/** ADR-029's starting values; hitImpulse is this builder's starting value, for the owner to tune. */
const MATTER: JayMatter = { jayMassKg: 70, pushMassKg: 32, strainFactor: 3, supportSpeed: 30, hitImpulse: 200, pushGraceSteps: 6, carryRunFloor: 0.6, carryJumpFloor: 0.75 };
const WIZ = { ...TUNING, wizardWidth: 54, airJumps: 1 };
const FLOOR = 1200;
const PX_PER_M = 32;
const steps = (s: number) => Math.round(s / FIXED_DT);
/** Mass of a w × h prop of this kind, kg (area in m² × density). */
const massOf = (kind: PropKind, w: number, h: number) => ((w / PX_PER_M) * (h / PX_PER_M)) * PROPS.density[kind];

type Box = { kind: PropKind; x: number; y: number; w: number; h: number };
const scene = (o: { boxes?: Box[]; solids?: { x: number; y: number; w: number; h: number; blockId: number }[]; jayX: number; jayY?: number; seed?: number }) => {
  const lv = level({ width: 2000, height: FLOOR, solids: o.solids ?? [] });
  const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(o.seed ?? 7), jay: MATTER, maxSlopeDeg: WIZ.maxSlopeDeg });
  const ids = (o.boxes ?? []).map((b) => {
    const id = physics.addProp({ kind: b.kind, x: b.x, y: b.y, w: b.w, h: b.h });
    if (id === null) throw new Error("no prop");
    physics.placeProp(id, b.x, b.y);
    return id;
  });
  for (let i = 0; i < 30; i++) physics.step(); // they settle
  const world = createWorld(lv, WIZ, { x: o.jayX, y: (o.jayY ?? FLOOR) - WIZ.wizardHeight });
  world.matter = MATTER;
  world.surfaces = physics.surfaces();
  const events: StepEvent[] = [];
  /** One fixed step in ADR-029's order: his body and weight, the solver, then the controller with the report. */
  const tick = (commands: Command[] = []) => {
    physics.setJay(jayBodyOf(world.wizard));
    physics.bear(loadOf(world, MATTER.jayMassKg));
    physics.step();
    world.surfaces = physics.surfaces();
    world.contacts = physics.jayContacts();
    const out = step(world, commands, FIXED_DT);
    events.push(...out);
    return out;
  };
  const prop = (id: number) => physics.props().find((p) => p.id === id)!;
  return { world, physics, ids, tick, prop, events };
};
/** Jay's box and a prop's (upright) box overlap by this much along x, px; ≤ 0 when apart. */
const overlapX = (w: { x: number; w: number }, p: { x: number; w: number }) => Math.min(w.x + w.w, p.x + p.w / 2) - Math.max(w.x, p.x - p.w / 2);

describe("ADR-029: Jay meets matter through the solver", () => {
  it("PL7: a word he knocks loose inside his box is knocked toward the camera: it never meets him, rests, and settles back into Play once its spot is clear", () => {
    // He stands on a line with words lying on it inside his box. Met at once, his body pushes
    // the loose word out the shortest way, down through the line: it falls through, or (the
    // e2e census flake) the line catches it back, every step, and it never sleeps. In Fore
    // (ADR-031) it rests on its line in front of him and meets him not at all.
    const PIECES: PiecePhysics = { maxPieces: 200, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720, neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6 };
    const gate: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
    const LINE = 1000;
    for (const wordX of [512, 530, 548]) {
      const lv = level({ width: 2000, height: FLOOR, platforms: [{ x0: 200, x1: 900, y: LINE, blockId: 0, charStart: 0, charEnd: 50, kind: "line" }] });
      const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(7), jay: MATTER, maxSlopeDeg: WIZ.maxSlopeDeg, pieces: PIECES });
      physics.addCompound([{ key: "0:0", x: wordX, y: LINE - 8, w: 47, h: 15 }]);
      const world = createWorld(lv, WIZ, { x: 500, y: LINE - WIZ.wizardHeight });
      world.matter = MATTER;
      const tick = () => {
        physics.setJay(jayBodyOf(world.wizard));
        physics.bear(loadOf(world, MATTER.jayMassKg));
        physics.step(gate);
        world.surfaces = physics.surfaces();
        world.contacts = physics.jayContacts();
        step(world, [], FIXED_DT);
      };
      for (let i = 0; i < 10; i++) tick();
      const blow: StrikeRecord = { from: { x: wordX - 30, y: LINE - 8 }, to: { x: wordX, y: LINE - 8 }, v: { x: 300, y: 0 }, mass: 2 };
      physics.strike(blow, gate);
      expect(physics.compounds().loose.length, `x ${wordX}: knocked loose`).toBe(1);
      expect(physics.props()[0]!.plane, `x ${wordX}: knocked toward the camera`).toBe("fore");
      for (let i = 0; i < steps(4); i++) {
        tick();
        expect(world.contacts, `x ${wordX}, step ${i}: it never meets him`).toEqual([]);
        expect(physics.planeViolations()).toEqual([]);
      }
      const [piece] = physics.props();
      // Still on the line it lay on (not pushed down through it), asleep, and in Fore while he stands on it.
      expect({ wordX, onLine: piece!.y < LINE, sleeping: piece!.sleeping, plane: piece!.plane }).toEqual({ wordX, onLine: true, sleeping: true, plane: "fore" });
      expect(world.wizard.x).toBe(500);
      // He walks away: the word settles back into Play once he is clear of it.
      step(world, [{ t: "move", x: -1 }], FIXED_DT);
      for (let i = 0; i < steps(1.5); i++) tick();
      expect(physics.props()[0]!.plane, `x ${wordX}: back in Play`).toBe("play");
      expect(physics.props()[0]!.y, `x ${wordX}: on its line`).toBeLessThan(LINE);
    }
  });

  it("a word resting against him falls asleep, and he doesn't drift (a lean is not a blow)", () => {
    for (const overlap of [0, 4, 8, 12]) for (const drop of [0, 10]) {
      const s = scene({ jayX: 500 });
      const id = s.physics.addProp({ kind: "word", x: 500 + WIZ.wizardWidth + 23 - overlap, y: FLOOR - 8 - drop, w: 47, h: 15 })!;
      s.physics.throwProp(id, 0, 0); // let go against his side
      for (let i = 0; i < steps(6); i++) s.tick();
      expect({ overlap, drop, sleeping: s.prop(id).sleeping }).toEqual({ overlap, drop, sleeping: true });
      expect(s.world.wizard.vx).toBe(0);
      expect(s.world.wizard.x).toBe(500);
    }
  });

  it("T1: standing on a resting prop he is supported, and can jump and use coyote time from it", () => {
    const s = scene({ boxes: [{ kind: "crate", x: 600, y: FLOOR - 20, w: 160, h: 40 }], jayX: 560, jayY: FLOOR - 40 - 30 });
    for (let i = 0; i < steps(0.5); i++) s.tick();
    expect(groundOf(s.world.wizard)).toMatchObject({ kind: "prop", id: s.ids[0] });
    // He jumps from it.
    expect(s.tick([{ t: "jump", down: true }]).some((e) => e.t === "jumped")).toBe(true);
    s.tick([{ t: "jump", down: false }]);
    for (let i = 0; i < steps(1) && !onGround(s.world.wizard); i++) s.tick();
    expect(groundOf(s.world.wizard)).toMatchObject({ kind: "prop", id: s.ids[0] });
    // He walks off its right edge and jumps within coyote time: still a ground jump.
    s.tick([{ t: "move", x: 1 }]);
    for (let i = 0; i < steps(2) && onGround(s.world.wizard); i++) s.tick();
    expect(onGround(s.world.wizard)).toBe(false);
    expect(s.tick([{ t: "jump", down: true }]).some((e) => e.t === "jumped")).toBe(true);
  });

  /**
   * T2 (ruling on A2): he stands on a line of attached words. Each step his weight is a load
   * of jayMassKg × g × dt N·s on the attachments under his feet; one gives way only after the
   * load passes its load capacity loadBreakSteps steps in a row. As the game does (L2), what
   * comes off leaves a hole the same step.
   */
  /** Content's piece tuning, as the game has it (sim's tests take content's values as their own numbers). */
  const LEDGE_PIECES: PiecePhysics = { maxPieces: 200, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720, neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6 };
  /** `letters`: each word as five 10 px letters held by their word (B1, L3). */
  const ledge = (material: (base: MatterMaterial) => MatterMaterial, count = 5, letters = false) => {
    const PIECES = LEDGE_PIECES;
    const gate: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
    const LINE = 1000;
    const words0 = Array.from({ length: count }, (_, i) => 520 - Math.floor((count - 1) / 2) * 50 + i * 50);
    const lv = level({ width: 2000, height: FLOOR, platforms: [{ x0: words0[0]! - 25, x1: words0.at(-1)! + 25, y: LINE, blockId: 0, charStart: 0, charEnd: 50, kind: "line" }] });
    const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(7), jay: MATTER, maxSlopeDeg: WIZ.maxSlopeDeg, pieces: PIECES });
    const m = material(defaultMatterMaterial(PROPS, PIECES));
    const words = words0.flatMap((x, i) => letters
      ? Array.from({ length: 5 }, (_, j) => ({ key: `0:${i}.${j}`, x: x - 20 + j * 10, y: LINE + 2 + 9, w: 10, h: 18, material: m, group: `0:${i}` }))
      : [{ key: `0:${i}`, x, y: LINE + 2 + 9, w: 50, h: 18, material: m }]); // touching: no line left between their holes
    physics.addCompound(words);
    const world = createWorld(lv, WIZ, { x: 520, y: LINE - WIZ.wizardHeight });
    world.matter = MATTER;
    const events: PieceEvent[] = [];
    let nextHole = 1;
    const byKey = new Map(words.map((w) => [w.key, w]));
    const tick = (commands: Command[] = []) => {
      physics.setJay(jayBodyOf(world.wizard));
      physics.bear(loadOf(world, MATTER.jayMassKg));
      physics.step(gate);
      for (const e of physics.takeEvents()) {
        events.push(e);
        if (e.kind === "loose") for (const k of e.atoms) { const w = byKey.get(k)!; lv.addHole(nextHole++, [{ x: w.x - w.w / 2, y: w.y - w.h / 2, w: w.w, h: w.h }]); }
      }
      world.surfaces = physics.surfaces();
      world.contacts = physics.jayContacts();
      step(world, commands, FIXED_DT);
    };
    return { world, physics, events, tick };
  };
  /** His weight's load per step, N·s, with the tests' gravity. */
  const WEIGHT_PER_STEP = MATTER.jayMassKg * (WIZ.gravity / PX_PER_M) * FIXED_DT;

  it("T2: on a fragile attached ledge his weight breaks it on the loadBreakSteps-th step, and he falls the step after, never before", () => {
    // A fragile ledge of the two words he stands on, each holding less than half his weight per step.
    const s = ledge((base) => ({ ...base, loadCapacity: WEIGHT_PER_STEP / 4 }), 2);
    let broke = -1;
    let loaded = 0; // steps his weight was on the page
    for (let i = 0; i < 30 && broke < 0; i++) {
      if (onGround(s.world.wizard)) loaded++;
      s.tick();
      if (s.events.some((e) => e.kind === "cracked")) broke = loaded;
      else if (loaded > 0) expect(onGround(s.world.wizard), `step ${i}: standing until it breaks`).toBe(true);
    }
    expect(broke).toBe(LEDGE_PIECES.loadBreakSteps);
    expect(s.events.some((e) => e.kind === "loose")).toBe(true);
    s.tick();
    expect(onGround(s.world.wizard), "the step after the break he falls").toBe(false);
  });

  it("T2 with letters (B1): a word of letters gives way under his weight on the same step as the whole word, all its letters at once", () => {
    const run = (letters: boolean) => {
      const s = ledge((base) => ({ ...base, loadCapacity: WEIGHT_PER_STEP / 3 }), 2, letters);
      let broke = -1;
      for (let i = 0; i < 30 && broke < 0; i++) { s.tick(); if (s.events.some((e) => e.kind === "cracked")) broke = i; }
      const cracked = s.events.filter((e) => e.kind === "cracked").map((e) => (e as { atom: string }).atom);
      return { broke, cracked };
    };
    const words = run(false), letters = run(true);
    expect(words.broke).toBeGreaterThan(0);
    expect(letters.broke).toBe(words.broke);
    // Every letter of each word that gave way, not one letter of it.
    const groups = new Set(letters.cracked.map((k) => k.split(".")[0]));
    expect(letters.cracked.sort()).toEqual([...groups].flatMap((g) => [0, 1, 2, 3, 4].map((j) => `${g}.${j}`)).sort());
    expect([...groups].sort()).toEqual([...words.cracked].sort());
  });

  it("T2: ordinary text holds at least twice his weight per step, so standing and walking on it breaks nothing", () => {
    // With content's own numbers (the 2× check on content itself: apps/extension/test/tuning-defaults.test.ts).
    expect(LEDGE_PIECES.loadCapacity).toBeGreaterThanOrEqual(2 * WEIGHT_PER_STEP);
    const s = ledge((base) => base);
    for (let i = 0; i < steps(2); i++) s.tick();
    for (let i = 0; i < steps(1); i++) s.tick([{ t: "move", x: i < steps(0.5) ? 1 : -1 }]);
    expect(s.events).toEqual([]);
    expect(onGround(s.world.wizard)).toBe(true);
  });

  it("T2: a load over capacity that lets up before loadBreakSteps steps in a row breaks nothing", () => {
    const s = ledge((base) => ({ ...base, loadCapacity: WEIGHT_PER_STEP / 4 }), 2);
    // Short hops: never loadBreakSteps steps standing in a row.
    for (let hop = 0; hop < 6; hop++) {
      for (let i = 0; i < LEDGE_PIECES.loadBreakSteps - 2 && onGround(s.world.wizard); i++) s.tick();
      s.tick([{ t: "jump", down: true }]);
      s.tick([{ t: "jump", down: false }]);
      for (let i = 0; i < steps(1) && !onGround(s.world.wizard); i++) s.tick();
    }
    expect(s.events.filter((e) => e.kind === "cracked")).toEqual([]);
  });

  it("one support angle (the ruling on decision 5): on a 45° face the controller stands him and the solver treats it as support", () => {
    // A crate leaning at 45° between the floor and a wall. Before the ruling the contract used
    // 40°, so a face he stood on by the controller was a side contact for the solver.
    const wall = { x: 1100, y: FLOOR - 400, w: 40, h: 400, blockId: -1 };
    const L = 240, T = 30, a = Math.PI / 4;
    const cx = wall.x - (L / 2) * Math.cos(a) - (T / 2) * Math.sin(a);
    const cy = FLOOR - (L / 2) * Math.sin(a) - (T / 2) * Math.cos(a);
    const lv = level({ width: 2000, height: FLOOR, solids: [wall] });
    const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(7), jay: MATTER, maxSlopeDeg: WIZ.maxSlopeDeg });
    const id = physics.addProp({ kind: "crate", x: cx, y: cy, w: L, h: T })!;
    physics.placeProp(id, cx, cy, -a);
    for (let i = 0; i < 60; i++) physics.step();
    const lean = physics.props()[0]!;
    expect(Math.abs(Math.abs(lean.angle) - a), "it leans at 45°").toBeLessThan(0.05);
    const world = createWorld(lv, WIZ, { x: lean.x - WIZ.wizardWidth / 2, y: lean.y - 120 });
    world.matter = MATTER;
    let stood = 0;
    for (let i = 0; i < steps(1.5); i++) {
      physics.setJay(jayBodyOf(world.wizard));
      physics.bear(loadOf(world, MATTER.jayMassKg));
      physics.step();
      world.surfaces = physics.surfaces();
      world.contacts = physics.jayContacts();
      step(world, [], FIXED_DT);
      // Landing on it and standing, his contact with it is support: disabled in pre-solve, no impulse.
      for (const c of world.contacts) if (c.id === id) expect(c.impulse, `step ${i}: support, not a side contact`).toBe(0);
      if (groundOf(world.wizard)?.kind === "prop") stood++;
    }
    expect(stood, "the controller stands him on the 45° face").toBeGreaterThan(10);
  });

  it("standing still on a prop, his weight lets it fall asleep and keeps it asleep (B4 settle flake)", () => {
    // His weight was applied with Planck's wake flag every step: the prop slept for a step every
    // half second, his weight woke it, and it never stayed resting (the e2e settle timeout).
    const s = scene({ boxes: [{ kind: "crate", x: 600, y: FLOOR - 20, w: 160, h: 40 }], jayX: 560, jayY: FLOOR - 40 - 30 });
    for (let i = 0; i < steps(1); i++) s.tick(); // he lands on it and it settles
    expect(groundOf(s.world.wizard)).toMatchObject({ kind: "prop", id: s.ids[0] });
    let awakeSteps = 0;
    for (let i = 0; i < steps(2); i++) {
      s.tick();
      if (!s.physics.prop(s.ids[0]!).sleeping) awakeSteps++;
    }
    expect(awakeSteps).toBe(0);
    expect(onGround(s.world.wizard)).toBe(true);
  });

  it("a speck of speed he reports while standing still doesn't keep a prop leaning on him awake (B4 settle flake)", () => {
    // Riding a prop, the controller can report its last hair of speed (0.002 px/s) with his
    // place unchanged. The solver moved his body by it, setJay teleported it back, and Planck
    // wakes what it teleports: a piece resting against his side never slept.
    const jayX = 560;
    const s = scene({ boxes: [{ kind: "word", x: jayX + WIZ.wizardWidth + 20 - 0.5, y: FLOOR - 8, w: 40, h: 16 }], jayX });
    for (let i = 0; i < steps(1); i++) s.tick();
    expect(s.world.contacts.some((c) => c.id === s.ids[0]), "it leans on him").toBe(true);
    let awakeSteps = 0;
    for (let i = 0; i < steps(2); i++) {
      s.physics.setJay({ ...jayBodyOf(s.world.wizard), vx: 0, vy: -0.002 });
      s.physics.bear(loadOf(s.world, MATTER.jayMassKg));
      s.physics.step();
      if (i >= steps(1) && !s.physics.prop(s.ids[0]!).sleeping) awakeSteps++;
    }
    expect(awakeSteps).toBe(0);
  });

  it("T3: walking into a prop heavier than strainFactor × pushMassKg, he stops within one step, it moves at most v·dt, and strain fires once", () => {
    // "Within one step": from his first contact on, he goes on by at most one step's motion (decision 3's bound).
    const heavy = { kind: "image" as const, x: 900, y: FLOOR - 100, w: 260, h: 200 };
    expect(massOf(heavy.kind, heavy.w, heavy.h)).toBeGreaterThan(MATTER.strainFactor * MATTER.pushMassKg);
    const s = scene({ boxes: [heavy], jayX: 640 });
    const startX = s.prop(s.ids[0]!).x;
    s.tick([{ t: "move", x: 1 }]);
    let firstX: number | null = null;
    for (let i = 0; i < steps(1.5); i++) {
      s.tick();
      if (firstX === null && s.world.contacts.some((c) => c.id === s.ids[0])) firstX = s.world.wizard.x;
      if (firstX !== null) expect(s.world.wizard.x - firstX).toBeLessThanOrEqual(WIZ.walkSpeed * FIXED_DT);
    }
    expect(firstX).not.toBeNull();
    expect(s.world.wizard.vx).toBe(0);
    expect(Math.abs(s.prop(s.ids[0]!).x - startX)).toBeLessThanOrEqual(WIZ.walkSpeed * FIXED_DT + 0.5);
    expect(s.events.filter((e) => e.t === "strain")).toHaveLength(1);
  });

  it("the six values change live (playtest α): with a larger pushMassKg he pushes T3's heavy prop", () => {
    const heavy = { kind: "image" as const, x: 900, y: FLOOR - 100, w: 260, h: 200 };
    const strong = { ...MATTER, pushMassKg: 150 }; // 3 × 150 kg over its mass: not heavy for him now
    expect(massOf(heavy.kind, heavy.w, heavy.h)).toBeLessThan(strong.strainFactor * strong.pushMassKg);
    const s = scene({ boxes: [heavy], jayX: 640 });
    s.physics.setJayMatter(strong);
    s.world.matter = strong;
    const startX = s.prop(s.ids[0]!).x;
    s.tick([{ t: "move", x: 1 }]);
    for (let i = 0; i < steps(1.5); i++) s.tick();
    expect(s.prop(s.ids[0]!).x - startX).toBeGreaterThan(40);
    expect(s.events.some((e) => e.t === "strain")).toBe(false);
  });

  it("T4: pushing a light prop, it moves at v_push and he doesn't sink into it", () => {
    const light = { kind: "word" as const, x: 800, y: FLOOR - 15, w: 60, h: 30 };
    expect(massOf(light.kind, light.w, light.h)).toBeLessThan(MATTER.pushMassKg); // v_push = v_walk
    const s = scene({ boxes: [light], jayX: 640 });
    s.tick([{ t: "move", x: 1 }]);
    const speeds: number[] = [];
    for (let i = 0; i < steps(1.5); i++) {
      s.tick();
      const p = s.prop(s.ids[0]!);
      expect(overlapX(s.world.wizard, p)).toBeLessThanOrEqual(WIZ.walkSpeed * FIXED_DT + 1);
      if (s.world.contacts.some((c) => c.id === s.ids[0])) speeds.push(p.vx);
    }
    expect(speeds.length).toBeGreaterThan(30);
    const late = speeds.slice(-20);
    for (const v of late) expect(v).toBeGreaterThan(WIZ.walkSpeed * 0.8);
    for (const v of late) expect(v).toBeLessThan(WIZ.walkSpeed * 1.1);
  });

  it("T4: a prop of 2 × pushMassKg moves at half his walking speed", () => {
    const mid = { kind: "image" as const, x: 900, y: FLOOR - 64, w: 256, h: 128 };
    const M = massOf(mid.kind, mid.w, mid.h);
    expect(M).toBeCloseTo(2 * MATTER.pushMassKg, 6);
    const s = scene({ boxes: [mid], jayX: 640 });
    s.tick([{ t: "move", x: 1 }]);
    const speeds: number[] = [];
    for (let i = 0; i < steps(2); i++) {
      s.tick();
      if (s.world.contacts.some((c) => c.id === s.ids[0])) speeds.push(s.world.wizard.vx);
    }
    const late = speeds.slice(-20);
    expect(late.length).toBe(20);
    for (const v of late) expect(v).toBeCloseTo(WIZ.walkSpeed * (MATTER.pushMassKg / M), 0);
    expect(s.events.some((e) => e.t === "strain")).toBe(false);
  });

  it("T5: a prop thrown at him knocks him back by J / jayMassKg, and the hit reaction fires above hitImpulse only", () => {
    const hit = (kind: PropKind, w: number, h: number, speed: number) => {
      const s = scene({ jayX: 600 });
      const y = FLOOR - WIZ.wizardHeight / 2;
      const id = s.physics.addProp({ kind, x: 600 + WIZ.wizardWidth + w / 2 + 4, y, w, h })!;
      s.physics.throwProp(id, -speed, 0);
      let impulse = 0;
      let dv = 0;
      for (let i = 0; i < steps(0.3) && impulse === 0; i++) {
        const before = s.world.wizard.vx;
        s.tick(); // the solver reports the strike, and the controller then reads it before he moves (decision 3)
        const c = s.world.contacts.find((q) => q.id === id);
        if (c && c.impulse > 0) {
          impulse = c.impulse;
          dv = s.world.wizard.vx - before;
        }
      }
      return { impulse, dv, knocked: s.events.filter((e) => e.t === "knocked") };
    };
    const soft = hit("word", 40, 20, 900);
    const hard = hit("image", 256, 40, 900);
    expect(soft.impulse).toBeGreaterThan(0);
    expect(soft.impulse).toBeLessThan(MATTER.hitImpulse);
    expect(hard.impulse).toBeGreaterThan(MATTER.hitImpulse);
    // Knockback toward −x, in proportion to J: Δv = J / jayMassKg (m/s), in px/s.
    for (const h of [soft, hard]) expect(h.dv).toBeCloseTo(-(h.impulse / MATTER.jayMassKg) * PX_PER_M, -1);
    expect(soft.knocked).toHaveLength(0);
    expect(hard.knocked).toHaveLength(1);
  });

  it("T5: his own walk into a resting prop gives him no knockback", () => {
    const light = { kind: "word" as const, x: 800, y: FLOOR - 15, w: 60, h: 30 };
    const s = scene({ boxes: [light], jayX: 640 });
    s.tick([{ t: "move", x: 1 }]);
    for (let i = 0; i < steps(1); i++) {
      s.tick();
      expect(s.world.wizard.vx).toBeGreaterThanOrEqual(0);
    }
    expect(s.events.some((e) => e.t === "knocked")).toBe(false);
  });

  // ADR-031: planes of existence. What he holds is in Near; letting go is Near → Play once the spot is clear.
  it("PL2: let go inside his body, an item waits in Near (on the floor, never in him or through it) and enters Play once its spot is clear", () => {
    const s = scene({ jayX: 600 });
    s.tick();
    const w = s.world.wizard;
    const [cx, cy] = [w.x + w.w / 2, w.y + w.h / 2];
    const id = s.physics.addProp({ kind: "word", x: cx, y: cy, w: 40, h: 20 })!;
    s.physics.carry(id, cx, cy);
    s.tick();
    expect(s.prop(id).plane, "in his hand").toBe("near");
    s.physics.placeProp(id, cx, cy);
    expect(s.prop(id).plane, "its spot in Play is inside him").toBe("near");
    for (let i = 0; i < steps(2); i++) {
      s.tick();
      expect(s.prop(id).plane).toBe("near");
      expect(s.world.contacts.some((c) => c.id === id), `step ${i}: it never meets him`).toBe(false);
      expect(s.physics.planeViolations()).toEqual([]);
    }
    const waiting = s.prop(id);
    expect(waiting.mode, "at rest").toBe("resting");
    expect(waiting.y + waiting.h / 2, "on the floor, not through it").toBeLessThanOrEqual(FLOOR + 1);
    expect(waiting.y, "on the floor at his feet").toBeGreaterThan(FLOOR - 20);
    // He walks away: once its spot is clear, it enters Play, beside him and never inside him.
    s.tick([{ t: "move", x: 1 }]);
    let entered = -1;
    for (let i = 0; i < steps(1.5) && entered < 0; i++) {
      s.tick();
      if (s.prop(id).plane === "play") entered = i;
    }
    expect(entered, "it enters Play").toBeGreaterThanOrEqual(0);
    expect(overlapX(s.world.wizard, s.prop(id)), "clear of him when it enters").toBeLessThanOrEqual(1);
    s.tick([{ t: "move", x: 0 }]);
    // In Play it is matter to him again: walking back into it pushes it.
    for (let i = 0; i < steps(0.5); i++) s.tick();
    const x0 = s.prop(id).x;
    s.tick([{ t: "move", x: -1 }]);
    for (let i = 0; i < steps(1.5); i++) s.tick();
    expect(s.prop(id).x, "he pushes it").toBeLessThan(x0 - 20);
  });

  it("PL4: the kick's boot is a body in Play for the strike's steps only: it shoves loose matter through the solver, the sweep breaks attached words only, and no boot survives", () => {
    const PIECES: PiecePhysics = { maxPieces: 200, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720, neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6 };
    const gate: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
    const LINE = 1000;
    for (const facing of [1, -1] as const) {
      const lv = level({ width: 2000, height: FLOOR, platforms: [{ x0: 100, x1: 1100, y: LINE, blockId: 0, charStart: 0, charEnd: 50, kind: "line" }] });
      const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(7), jay: MATTER, maxSlopeDeg: WIZ.maxSlopeDeg, pieces: PIECES });
      const world = createWorld(lv, WIZ, { x: 500, y: LINE - WIZ.wizardHeight });
      world.matter = MATTER;
      const front = facing === 1 ? 500 + WIZ.wizardWidth : 500;
      // A loose word on the line at his boot, and an attached word just past it on the other side's mirror.
      const loose = physics.addProp({ kind: "word", x: front + facing * 10, y: LINE - 8, w: 16, h: 15 })!;
      physics.placeProp(loose, front + facing * 10, LINE - 8);
      const melee: Melee = createMelee();
      const tick = () => {
        physics.setJay(jayBodyOf(world.wizard));
        physics.setKick(world.wizard, melee);
        physics.bear(loadOf(world, MATTER.jayMassKg));
        physics.step(gate);
        world.surfaces = physics.surfaces();
        world.contacts = physics.jayContacts();
        step(world, [], FIXED_DT);
      };
      for (let i = 0; i < 30; i++) tick();
      expect(physics.boot(), "no boot before a kick").toBeNull();
      const bodies = physics.bodyCount();
      const x0 = physics.props().find((p) => p.id === loose)!.x;
      // A kick, tick by tick: the boot exists in its active steps only, posed from the kick's timing.
      melee.active = { tick: 0, facing, struck: false };
      const seen: number[] = [];
      for (let t = 0; t < GROUND_KICK.startupTicks + GROUND_KICK.activeTicks + GROUND_KICK.recoveryTicks; t++) {
        melee.active.tick = t;
        tick();
        const b = physics.boot();
        if (b) seen.push(t);
        if (b) expect(facing === 1 ? b.x - b.w / 2 : b.x + b.w / 2, `tick ${t}: from his front`).toBeCloseTo(front, 5);
        expect(physics.planeViolations()).toEqual([]);
      }
      melee.active = null;
      tick();
      expect(seen, "the strike's active steps").toEqual(Array.from({ length: GROUND_KICK.activeTicks }, (_, i) => GROUND_KICK.startupTicks + i));
      expect(physics.boot(), "no boot survives the strike").toBeNull();
      expect(physics.bodyCount(), "no boot body left in the world").toBe(bodies);
      expect((physics.props().find((p) => p.id === loose)!.x - x0) * facing, "the boot shoves the loose word through the solver").toBeGreaterThan(4);
      // The sweep's record loads attached material only: a loose prop is not its target.
      const record = kickRecord(world.wizard, { active: { tick: GROUND_KICK.startupTicks, facing, struck: false }, buffered: 0 }, PIECES)!;
      expect(record.attachedOnly).toBe(true);
      physics.placeProp(loose, front + facing * 6, LINE - 8);
      for (let i = 0; i < 30; i++) tick();
      expect(physics.strike(record, gate).hit, "the sweep passes loose matter").not.toBe("prop");
      // An attached word at his boot: the sweep breaks it.
      physics.removeProp(loose);
      physics.addCompound([{ key: "0:0", x: front + facing * 8, y: LINE - 8, w: 16, h: 15 }]);
      for (let i = 0; i < 5; i++) tick();
      expect(physics.strike(record, gate).hit, "the sweep breaks an attached word").toBe("piece");
    }
  });

  it("PL1 and PL5: carrying in Near, he walks through loose matter and turns, and the held item meets nothing in Play", () => {
    const s = scene({ jayX: 500, boxes: [
      { kind: "word", x: 700, y: FLOOR - 8, w: 47, h: 15 },
      { kind: "crate", x: 820, y: FLOOR - 30, w: 40, h: 60 },
      { kind: "word", x: 380, y: FLOOR - 8, w: 47, h: 15 },
    ] });
    s.tick();
    const w = s.world.wizard;
    // Held low, at his shins, so it sweeps through the words on the floor as he walks.
    const hand = () => ({ x: w.x + w.w / 2 + w.facing * 34, y: w.y + w.h - 25 });
    const held = s.physics.addProp({ kind: "image", x: hand().x, y: hand().y, w: 60, h: 40 })!;
    s.physics.carry(held, hand().x, hand().y);
    const walk = (x: -1 | 1, n: number) => {
      s.tick([{ t: "move", x }]);
      for (let i = 0; i < n; i++) {
        s.physics.carry(held, hand().x, hand().y); // the hand follows him (PL5: through the turn)
        s.tick();
        expect(s.prop(held).plane, `step ${i}: held in Near`).toBe("near");
        expect(s.physics.crossPlaneContacts(), `step ${i}: no contact across planes`).toEqual([]);
        expect(s.world.contacts.some((c) => c.id === held), `step ${i}: the held item never meets him`).toBe(false);
        expect(s.physics.planeViolations()).toEqual([]);
      }
    };
    walk(1, steps(1.2)); // into the word and the crate ahead
    walk(-1, steps(2)); // he turns: the hand swings through his body, and on to the word behind
    walk(1, steps(0.4)); // and back
  });

  it("PL3: a throw from his hand enters Play at release and hits matter in Play", () => {
    const s = scene({ jayX: 600, boxes: [{ kind: "crate", x: 1000, y: FLOOR - 20, w: 40, h: 40 }] });
    const crate = s.ids[0]!;
    s.tick();
    const w = s.world.wizard;
    const [hx, hy] = [w.x + w.w + 30, w.y + w.h / 2]; // in his hand, ahead of him
    const id = s.physics.addProp({ kind: "word", x: hx, y: hy, w: 40, h: 20 })!;
    s.physics.carry(id, hx, hy);
    s.tick();
    const x0 = s.prop(crate).x;
    s.physics.throwProp(id, 900, -100);
    expect(s.prop(id).plane, "Near → Play at release").toBe("play");
    for (let i = 0; i < steps(1); i++) s.tick();
    expect(s.prop(crate).x, "the throw hits the crate").toBeGreaterThan(x0 + 2);
  });

  it("a prop resting against him while he stands still falls asleep (his body doesn't keep it awake)", () => {
    // A crate on the floor against his right side, 0.1 px inside it (within the solver's slop).
    const s = scene({ jayX: 600, boxes: [{ kind: "crate", x: 600 + WIZ.wizardWidth + 20 - 0.1, y: FLOOR - 20, w: 40, h: 40 }] });
    const id = s.ids[0]!;
    for (let i = 0; i < steps(3); i++) s.tick();
    expect(s.world.contacts.some((c) => c.id === id)).toBe(true);
    expect(s.prop(id).mode).toBe("resting");
  });

  it("T6: on a prop on a prop, his weight reaches the bottom prop, and nothing pops", () => {
    // The bottom prop is a rule balanced on a support; the top one sits centred on it. Only his
    // weight, standing on the top prop's left half, can tip the rule: it reaches it through the top prop.
    // (Not on its very edge: there his weight falls outside its base once it tilts, and it topples.)
    const support = { x: 980, y: FLOOR - 40, w: 40, h: 40, blockId: -1 };
    const rule = { kind: "crate" as const, x: 1000, y: support.y - 5, w: 400, h: 10 };
    const top = { kind: "crate" as const, x: 1000, y: support.y - 10 - 20, w: 200, h: 40 };
    const s = scene({ boxes: [rule, top], solids: [support], jayX: 925, jayY: support.y - 10 - 40 - 4 });
    const tilt = (p: { w: number; angle: number }) => -p.w * Math.sin(p.angle);
    expect(Math.abs(tilt(s.prop(s.ids[0]!)))).toBeLessThan(0.5); // balanced before he arrives
    /** How far the top prop's lower corners are into the rule, below its top line (px; the deeper corner). */
    const sink = () => {
      const r = s.prop(s.ids[0]!), t = s.prop(s.ids[1]!);
      const ruleTop = (x: number) => r.y + (x - r.x) * Math.tan(r.angle) - r.h / 2 / Math.cos(r.angle);
      return Math.max(...[-1, 1].map((side) => {
        const lx = side * t.w / 2, ly = t.h / 2;
        const x = t.x + lx * Math.cos(t.angle) - ly * Math.sin(t.angle), y = t.y + lx * Math.sin(t.angle) + ly * Math.cos(t.angle);
        return y - ruleTop(x);
      }));
    };
    for (let i = 0; i < steps(4); i++) {
      s.tick();
      for (const p of s.physics.props()) expect(Math.hypot(p.vx, p.vy)).toBeLessThan(400); // nothing pops
      // The ruling's bound, every step: his weight reaching the light rule through the crate is at
      // most 4× the rule's own, and the crate under him isn't shoved by his kinematic body.
      expect(sink(), `step ${i}: the loaded corner sinks into the rule`).toBeLessThanOrEqual(6);
    }
    expect(groundOf(s.world.wizard)).toMatchObject({ kind: "prop", id: s.ids[1] });
    const r = s.prop(s.ids[0]!);
    const t = s.prop(s.ids[1]!);
    expect(tilt(r)).toBeGreaterThan(30); // the rule's left end is down
    // The top prop still lies on the rule: its centre above the rule's top line.
    const ruleTopAt = (x: number) => r.y + (x - r.x) * Math.tan(r.angle) - r.h / 2 / Math.cos(r.angle);
    expect(t.y).toBeLessThan(ruleTopAt(t.x));
    expect(Math.abs(t.x - r.x)).toBeLessThan(r.w / 2);
  });

  it("decision 5: a body under him that comes up at him meets him as a body; one dropping away is still support", () => {
    // Support is judged by how fast the surface under his feet comes at him, not by its centre's
    // speed: T6's crate dropped away under him as its rule tipped, and is support; here the crate
    // under him is flung straight up into his feet.
    const crate = { kind: "crate" as const, x: 1000, y: FLOOR - 20, w: 200, h: 40 };
    const s = scene({ boxes: [crate], jayX: 1000 - WIZ.wizardWidth / 2, jayY: FLOOR - 40 - 4 });
    for (let i = 0; i < 20; i++) s.tick();
    expect(groundOf(s.world.wizard)).toMatchObject({ kind: "prop", id: s.ids[0] });
    for (const c of s.world.contacts) expect(c.impulse, "standing on it: support").toBe(0);
    s.physics.throwProp(s.ids[0]!, 0, -600);
    let hit = 0;
    for (let i = 0; i < 6; i++) {
      s.tick();
      for (const c of s.world.contacts) if (c.id === s.ids[0]) hit = Math.max(hit, c.impulse);
    }
    expect(hit, "flung up into his feet, it meets him as a body").toBeGreaterThan(0);
  });

  it("T7: the same commands give identical traces over two runs", () => {
    const run = () => {
      const s = scene({ jayX: 300, boxes: [
        { kind: "word", x: 500, y: FLOOR - 15, w: 60, h: 30 },
        { kind: "image", x: 900, y: FLOOR - 100, w: 260, h: 200 },
        { kind: "crate", x: 1300, y: FLOOR - 20, w: 160, h: 40 },
      ] });
      const trace: string[] = [];
      const tape: Record<number, Command[]> = { 0: [{ t: "move", x: 1 }], 150: [{ t: "jump", down: true }], 160: [{ t: "jump", down: false }], 220: [{ t: "move", x: -1 }], 300: [{ t: "move", x: 0 }] };
      for (let i = 0; i < 360; i++) {
        if (i === 100) s.physics.throwProp(s.physics.addProp({ kind: "word", x: s.world.wizard.x + 200, y: FLOOR - 30, w: 40, h: 20 })!, -800, 0);
        const ev = s.tick(tape[i] ?? []);
        trace.push(JSON.stringify({ w: s.world.wizard, c: s.world.contacts, p: s.physics.props(), ev }));
      }
      return trace;
    };
    const a = run();
    const b = run();
    expect(b.length).toBe(a.length);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) throw new Error(`diverged at tick ${i}`);
  });

  it("T8: over seeded sequences with his contacts, no prop is ever inside him past one step's motion, and every state stays finite", { timeout: 30_000 }, () => { // 32 seeds × 240 steps: seconds under a loaded CI
    for (let seed = 1; seed <= 32; seed++) {
      const rng = seededRng(seed);
      const boxes: Box[] = Array.from({ length: 4 }, (_, i) => {
        const kinds: PropKind[] = ["word", "crate", "image", "heading"];
        const w = 30 + Math.floor(rng() * 200), h = 20 + Math.floor(rng() * 120);
        return { kind: kinds[i]!, x: 400 + i * 300 + Math.floor(rng() * 100), y: FLOOR - h / 2, w, h };
      });
      const s = scene({ jayX: 200, boxes, seed });
      for (let i = 0; i < 240; i++) {
        const r = rng();
        const commands: Command[] = r < 0.05 ? [{ t: "move", x: 1 }] : r < 0.1 ? [{ t: "move", x: -1 }] : r < 0.13 ? [{ t: "move", x: 0 }] :
          r < 0.16 ? [{ t: "jump", down: true }] : r < 0.2 ? [{ t: "jump", down: false }] : [];
        if (r > 0.99) s.physics.throwProp(s.physics.addProp({ kind: "word", x: s.world.wizard.x + 150, y: FLOOR - 40, w: 40, h: 20 })!, -700, -50);
        // Velocities at the step's start: the closing motion that one step can drive into an overlap.
        const was = { vx: s.world.wizard.vx, vy: s.world.wizard.vy };
        const before = new Map(s.physics.props().map((p) => [p.id, { vx: p.vx, vy: p.vy }]));
        s.tick(commands);
        const w = s.world.wizard;
        for (const v of [w.x, w.y, w.vx, w.vy]) expect(Number.isFinite(v)).toBe(true);
        for (const c of s.world.contacts) for (const v of [c.impulse, c.normal.x, c.normal.y, c.massKg]) expect(Number.isFinite(v)).toBe(true);
        expect(s.physics.planeViolations(), `seed ${seed}, tick ${i}: I12`).toEqual([]); // ADR-031 (PL9)
        for (const p of s.physics.props()) {
          for (const v of [p.x, p.y, p.vx, p.vy, p.angle]) expect(Number.isFinite(v)).toBe(true);
          if (p.plane !== "play") continue; // he meets only Play (ADR-031): what waits in Near or Fore may be inside him
          if (Math.abs(p.angle) > 0.05) continue; // the box test below is for upright props
          const ox = overlapX(w, p);
          const oy = Math.min(w.y + w.h, p.y + p.h / 2) - Math.max(w.y, p.y - p.h / 2);

          const b = before.get(p.id) ?? { vx: p.vx, vy: p.vy }; // a prop thrown in this step: its own speed
          const closing = Math.max(Math.hypot(was.vx - b.vx, was.vy - b.vy), Math.hypot(w.vx - p.vx, w.vy - p.vy));
          if (ox > 0 && oy > 0) expect(Math.min(ox, oy), `seed ${seed}, tick ${i}`).toBeLessThanOrEqual(closing * FIXED_DT + 2);
        }
      }
    }
  });
});
