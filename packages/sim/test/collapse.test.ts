// Support fractures: only committed cuts release the original contact, and the
// controller continues at a bounded fraction of the actual pre-snap fall speed.
import { describe, expect, it } from "vitest";
import { PIECES, PROPS } from "./support/piece-tuning.js";
import { seededRng } from "@webwiz/protocol";
import {
  FIXED_DT, createPhysics, createWorld, landingStrike, ledgeStrike, resumeCollapsedContact, step,
  type LandingContact, type LedgeContact, type PlatformInput, type Strike,
} from "../src/index.js";
import { level, TUNING } from "./support/movement.js";

const t = { ...TUNING, airJumps: 1 };
const p = PIECES;
const line = (x0: number, x1: number, y: number): PlatformInput => ({ x0, x1, y, blockId: 0, kind: "line", charStart: 0, charEnd: 100 });
const floorScene = (extra: PlatformInput[] = []) => {
  const lv = level({ platforms: [line(100, 400, 500), ...extra, line(0, 1000, 900)] });
  const world = createWorld(lv, t, { x: 191, y: 50 });
  world.wizard.airJumpsLeft = 0;
  let hit: LandingContact | undefined;
  let strike: Strike | null = null;
  const watch = { top: 50 };
  for (let i = 0; i < 120 && !hit; i++) {
    const events = step(world, [], FIXED_DT, c => { hit = c; });
    strike = landingStrike(watch, world.wizard, events, p, hit);
  }
  if (!hit || !strike) throw new Error("expected a hard text landing " + JSON.stringify({hit, strike, w:world.wizard, watch}));
  return { lv, world, hit, strike };
};

describe("collapse after a confirmed support fracture", () => {
  it("a full-size hole from a real Planck break resumes the fall without giving back an air jump", () => {
    const { lv, world, hit, strike } = floorScene();
    const physics = createPhysics({ level: lv, gravityPx: t.gravity, physics: PROPS, rng: seededRng(1), pieces: p });
    const id = physics.addPiece({ x: 200, y: 511, w: 60, h: 18, area: 350, surface: 0 })!;
    expect(physics.strike(strike.at, strike.impulse, strike.reach, strike.constraints)).toBe(id);
    physics.step();
    const event = physics.takeBreaks().find(b => b.kind === "page" && b.piece.id === id);
    if (event?.kind !== "page") throw new Error("expected a proposed fracture");
    // A solver proposal alone cannot remove support.
    expect(resumeCollapsedContact(world, { kind: "ground", contact: hit }, p.collapseRetention)).toBe(false);
    expect(physics.detachPiece(id, event.piece)).not.toBeNull();
    lv.addHole(1, [{ x: 170, y: 498, w: 60, h: 22 }], 0);
    expect(resumeCollapsedContact(world, { kind: "ground", contact: hit }, p.collapseRetention)).toBe(true);
    expect(world.wizard.vy).toBeCloseTo(hit.speed * p.collapseRetention);
    expect(world.wizard.airJumpsLeft).toBe(0);
    expect(world.wizard.coyote).toBe(0);
    const y = world.wizard.y;
    step(world, [], FIXED_DT);
    expect(world.wizard.y).toBeGreaterThan(y + 5);
    expect(world.wizard.contact.kind).toBe("air");
  });

  it("a narrow hole leaves support; a different line at the same height also holds", () => {
    const a = floorScene();
    a.lv.addHole(1, [{ x: 198, y: 498, w: 4, h: 22 }], 0);
    expect(resumeCollapsedContact(a.world, { kind: "ground", contact: a.hit }, p.collapseRetention)).toBe(false);
    const b = floorScene([line(160, 240, 500)]);
    b.lv.addHole(1, [{ x: 170, y: 498, w: 60, h: 22 }], 0);
    expect(resumeCollapsedContact(b.world, { kind: "ground", contact: b.hit }, p.collapseRetention)).toBe(false);
  });

  it("a settled prop can support the player but debris moving down does not freeze the fall", () => {
    const { world, lv, hit } = floorScene();
    lv.addHole(1, [{ x: 170, y: 498, w: 60, h: 22 }], 0);
    const prop = { id: 9, edge: [[170, 500], [230, 500]] as const, dx: 0, dy: 0, vx: 0, vy: 0 };
    world.surfaces = [prop];
    expect(resumeCollapsedContact(world, { kind: "ground", contact: hit }, p.collapseRetention)).toBe(false);
    world.surfaces = [{ ...prop, vy: 800 }];
    expect(resumeCollapsedContact(world, { kind: "ground", contact: hit }, p.collapseRetention)).toBe(true);
  });

  it("a player who already jumped or left the impact point never gets yanked downward by a late commit", () => {
    const a = floorScene();
    step(a.world, [{ t: "jump", down: true }], FIXED_DT);
    a.lv.addHole(1, [{ x: 170, y: 498, w: 60, h: 22 }], 0);
    const vy = a.world.wizard.vy;
    expect(vy).toBeLessThan(0);
    expect(resumeCollapsedContact(a.world, { kind: "ground", contact: a.hit }, p.collapseRetention)).toBe(false);
    expect(a.world.wizard.vy).toBe(vy);
  });
});

const ledgeScene = (side: -1 | 1, distance = 450) => {
  const lv = level({ platforms: [line(500, 800, 600)] });
  const world = createWorld(lv, t, { x: side === 1 ? 500 - t.wizardWidth : 800, y: 600 - distance });
  world.wizard.airJumpsLeft = 0;
  let hit: LedgeContact | undefined;
  for (let i = 0; i < 120 && !hit; i++) step(world, [], FIXED_DT, undefined, c => { hit = c; });
  if (!hit) throw new Error("expected a ledge catch " + JSON.stringify({w:world.wizard,side}));
  return { lv, world, hit, strike: ledgeStrike({ top: 600 - distance }, hit, p) };
};

describe("ledge catch material load", () => {
  it.each([1, -1] as const)("a high-momentum catch (%s) tears the actual edge and keeps falling", side => {
    const { lv, world, hit, strike } = ledgeScene(side);
    expect(world.wizard.contact.kind).toBe("ledge");
    expect(hit.speed).toBeGreaterThanOrEqual(p.ledgeSpeedMin);
    if (!strike) throw new Error("expected a high-momentum strike");
    expect(strike.constraints?.platform).toBe(0);
    const physics = createPhysics({ level: lv, gravityPx: t.gravity, physics: PROPS, rng: seededRng(1), pieces: p });
    const id = physics.addPiece({ x: hit.x + side * 25, y: 611, w: 50, h: 18, area: 300, surface: 0 })!;
    expect(physics.strike(strike.at, strike.impulse, strike.reach, strike.constraints)).toBe(id);
    physics.step();
    const event = physics.takeBreaks().find(b => b.kind === "page" && b.piece.id === id);
    if (event?.kind !== "page") throw new Error("expected edge fracture");
    expect(resumeCollapsedContact(world, { kind: "ledge", contact: hit }, p.collapseRetention)).toBe(false);
    expect(physics.detachPiece(id, event.piece)).not.toBeNull();
    lv.addHole(1, [{ x: side === 1 ? 500 : 750, y: 598, w: 50, h: 22 }], 0);
    expect(resumeCollapsedContact(world, { kind: "ledge", contact: hit }, p.collapseRetention)).toBe(true);
    expect(world.wizard.contact.kind).toBe("air");
    expect(world.wizard.ledgeLock).toBeGreaterThan(0);
    expect(world.wizard.vy).toBeCloseTo(hit.speed * p.collapseRetention);
    expect(world.wizard.airJumpsLeft).toBe(0);
    const y = world.wizard.y;
    step(world, [], FIXED_DT);
    expect(world.wizard.y).toBeGreaterThan(y + 5);
  });

  it("a normal short catch never loads the material", () => {
    const { strike, world } = ledgeScene(1, 100);
    expect(strike).toBeNull();
    expect(world.wizard.contact.kind).toBe("ledge");
  });
});
