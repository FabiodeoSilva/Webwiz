// ADR-029 decision 6, amended (architect, 2026-12-29; owner playtest 12-30): what Jay pushes
// weighs as the whole pushed chain (the body he touches, the bodies it presses on in the push
// direction, and the bodies riding on any of them), a chain that reaches static matter, a held
// body or more than 32 bodies is blocked, and a cap holds for pushGraceSteps while he keeps
// walking the same way. Tests T3b, T3c, T4b, T4c and T4d, written before the change.
import { describe, expect, it } from "vitest";
import { seededRng, type Command } from "@webwiz/protocol";
import type { JayMatter, PropKind, PropPhysics } from "@webwiz/content";
import { FIXED_DT, createPhysics, createWorld, jayBodyOf, loadOf, step, type StepEvent } from "../src/index.js";
import { TUNING, level } from "./support/movement.js";

const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 0, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const MATTER: JayMatter = { jayMassKg: 70, pushMassKg: 32, strainFactor: 3, supportSpeed: 30, hitImpulse: 200, pushGraceSteps: 6, carryRunFloor: 0.6, carryJumpFloor: 0.75 };
const WIZ = { ...TUNING, wizardWidth: 54, airJumps: 1 };
const FLOOR = 1200;
const PX_PER_M = 32;
const steps = (s: number) => Math.round(s / FIXED_DT);
const massOf = (kind: PropKind, w: number, h: number) => (w / PX_PER_M) * (h / PX_PER_M) * PROPS.density[kind];
type Box = { kind: PropKind; x: number; y: number; w: number; h: number };
/** An image of 128 × 128 px: 32 kg, pushMassKg. */
const SQUARE = (x: number, y = FLOOR - 64): Box => ({ kind: "image", x, y, w: 128, h: 128 });

const scene = (o: { boxes: Box[]; solids?: { x: number; y: number; w: number; h: number; blockId: number }[]; jayX: number; matter?: JayMatter }) => {
  const matter = o.matter ?? MATTER;
  const lv = level({ width: 3000, height: FLOOR, solids: o.solids ?? [] });
  const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(7), jay: matter, maxSlopeDeg: WIZ.maxSlopeDeg });
  const ids = o.boxes.map((b) => {
    const id = physics.addProp({ kind: b.kind, x: b.x, y: b.y, w: b.w, h: b.h });
    if (id === null) throw new Error("no prop");
    physics.placeProp(id, b.x, b.y);
    return id;
  });
  for (let i = 0; i < 60; i++) physics.step(); // they settle
  const world = createWorld(lv, WIZ, { x: o.jayX, y: FLOOR - WIZ.wizardHeight });
  world.matter = matter;
  world.surfaces = physics.surfaces();
  const events: StepEvent[] = [];
  const tick = (commands: Command[] = []) => {
    physics.setJay(jayBodyOf(world.wizard));
    physics.bear(loadOf(world, matter.jayMassKg));
    physics.step();
    world.surfaces = physics.surfaces();
    world.contacts = physics.jayContacts();
    events.push(...step(world, commands, FIXED_DT));
  };
  const prop = (id: number) => physics.props().find((p) => p.id === id)!;
  return { world, physics, ids, tick, prop, events };
};

/** Walks him right for `seconds`; his vx each step once the first prop has met him. */
const walk = (s: ReturnType<typeof scene>, seconds: number) => {
  s.tick([{ t: "move", x: 1 }]);
  const vx: number[] = [];
  let met = false;
  for (let i = 0; i < steps(seconds); i++) {
    s.tick();
    met ||= s.world.contacts.length > 0;
    if (met) vx.push(s.world.wizard.vx);
  }
  return vx;
};
const vPush = (massKg: number) => WIZ.walkSpeed * Math.min(1, MATTER.pushMassKg / massKg);
const mean = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

describe("ADR-029 decision 6, amended: the pushed chain", () => {
  it("T4b: two light props in a row, 2 × pushMassKg in total, move at half his walking speed", () => {
    expect(massOf("image", 128, 128)).toBeCloseTo(MATTER.pushMassKg, 6);
    const s = scene({ boxes: [SQUARE(900), SQUARE(1028)], jayX: 700 });
    const late = walk(s, 2.5).slice(-40);
    expect(late).toHaveLength(40);
    expect(mean(late)).toBeCloseTo(vPush(2 * MATTER.pushMassKg), -1); // within 5 px/s of 110
    for (const v of late) expect(Math.abs(v - vPush(64)) / vPush(64)).toBeLessThan(0.05);
    expect(s.events.some((e) => e.t === "strain")).toBe(false);
  });

  it("T3b: a row of light props heavier than strainFactor × pushMassKg in total strains: he stops, and strain fires once", () => {
    const row = [0, 1, 2, 3].map((k) => SQUARE(900 + 128 * k)); // 4 × 32 = 128 kg > 96
    const s = scene({ boxes: row, jayX: 700 });
    const start = s.ids.map((id) => s.prop(id).x);
    walk(s, 1.5);
    expect(s.world.wizard.vx).toBe(0);
    expect(s.events.filter((e) => e.t === "strain")).toHaveLength(1);
    s.ids.forEach((id, k) => expect(Math.abs(s.prop(id).x - start[k]!)).toBeLessThanOrEqual(WIZ.walkSpeed * FIXED_DT + 0.5));
  });

  it("T3c: a light row against a wall: he stops and strains, and no body is crushed past the penetration bound", () => {
    // Two light props (64 kg, pushable alone) pressed against a solid: the chain reaches static matter.
    const wallX = 900 + 128 + 64; // the second square's right side touches the wall
    const s = scene({ boxes: [SQUARE(900), SQUARE(1028)], solids: [{ x: wallX, y: FLOOR - 400, w: 60, h: 400, blockId: 9 }], jayX: 700 });
    walk(s, 2);
    expect(s.world.wizard.vx).toBe(0);
    expect(s.events.filter((e) => e.t === "strain")).toHaveLength(1);
    const [a, b] = s.ids.map((id) => s.prop(id));
    // Planck's linear slop is 0.005 m (0.16 px); one step's motion of his is the bound for the row.
    expect(b!.x + b!.w / 2).toBeLessThanOrEqual(wallX + WIZ.walkSpeed * FIXED_DT);
    expect(a!.x + a!.w / 2 - (b!.x - b!.w / 2)).toBeLessThanOrEqual(WIZ.walkSpeed * FIXED_DT);
    expect(s.world.wizard.x + s.world.wizard.w - (a!.x - a!.w / 2)).toBeLessThanOrEqual(WIZ.walkSpeed * FIXED_DT);
  });

  it("T4c: against a 64 kg prop his speed stays within ±5% of v_push after the first contact (no stutter)", () => {
    const mid = { kind: "image" as const, x: 900, y: FLOOR - 64, w: 256, h: 128 };
    expect(massOf(mid.kind, mid.w, mid.h)).toBeCloseTo(2 * MATTER.pushMassKg, 6);
    const s = scene({ boxes: [mid], jayX: 640 });
    const vx = walk(s, 2.5);
    // Decision 3's one-step lag: he meets it at his walking speed, so the first touch sends it
    // off at that speed and it slides ahead of him for about 0.3 s (friction brings it back to
    // v_push), never past walkSpeed. From 0.5 s on, his speed is steady.
    for (const v of vx) expect(v).toBeLessThanOrEqual(WIZ.walkSpeed);
    const after = vx.slice(steps(0.5));
    expect(after.length).toBeGreaterThan(80);
    for (const v of after) expect(Math.abs(v - vPush(64)) / vPush(64)).toBeLessThan(0.05);
  });

  it("T4d: a prop with another riding on top moves slower than the prop alone", () => {
    const alone = scene({ boxes: [SQUARE(900)], jayX: 700 });
    const loaded = scene({ boxes: [SQUARE(900), { kind: "image", x: 900, y: FLOOR - 128 - 32, w: 128, h: 64 }], jayX: 700 });
    const a = mean(walk(alone, 2).slice(-30));
    const b = mean(walk(loaded, 2).slice(-30));
    expect(a).toBeCloseTo(WIZ.walkSpeed, -1); // 32 kg: full speed
    expect(b).toBeLessThan(a - 30); // 48 kg: 147 px/s
    expect(b).toBeCloseTo(vPush(48), -1);
  });
});
