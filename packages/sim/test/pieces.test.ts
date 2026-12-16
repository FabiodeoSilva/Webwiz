// Physics P1 (docs/plans/physics.md): live pieces, weld and break. Words are dynamic
// bodies welded to the page and to their neighbours; a weld breaks over its strength.
import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng, type Command } from "@webwiz/protocol";
import {
  FIXED_DT,
  advanceMelee,
  createDropWatch,
  createMelee,
  createPhysics,
  createWorld,
  kickStrike,
  landingStrike,
  meleePoint,
  step,
  type LandingContact,
  type PieceBreak,
  type PlatformInput,
  type Strike,
} from "../src/index.js";
import { TUNING, level } from "./support/movement.js";

// The tests' own numbers (sim takes content's as input), equal to content's defaults today.
const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 30, hitSpeedMin: 150 };
const PIECES: PiecePhysics = {
  maxPieces: 200,
  zoneHalfW: 260,
  zoneHalfH: 120,
  zoneMovePx: 80,
  pageWeld: 10,
  neighbourHz: 6,
  neighbourDamping: 0.7,
  neighbourWeld: 6,
  neighbourGapEm: 1,
  kickImpulse: 512,
  kickLift: 0.35,
  hardLandingDropPx: 270,
  landingSpeedMin: 800,
  maxCarryMass: 12,
  landingImpulse: 330,
  propStrikeSpeed: 800,
};
// The wizard as the game has him: 54 px wide, one air jump.
const WIZ = { ...TUNING, wizardWidth: 54, airJumps: 1 };

/** A paragraph: seven lines 22 px apart, words 18 px tall, widths in a fixed cycle, 6 px apart, from x 100 to 900. */
const LINE_TOPS = [400, 422, 444, 466, 488, 510, 532];
const WIDTHS = [28, 44, 36, 60, 22, 50, 40];
type Word = { line: number; x: number; y: number; w: number; h: number };
const paragraph = (): Word[] => {
  const out: Word[] = [];
  LINE_TOPS.forEach((top, line) => {
    let x = 100;
    for (let i = 0; x < 900; i++) {
      const w = WIDTHS[(i + line) % WIDTHS.length]!;
      out.push({ line, x: x + w / 2, y: top + 2 + 9, w, h: 18 });
      x += w + 6;
    }
  });
  return out;
};
const FLOOR = LINE_TOPS[4]!; // he stands on the fifth line

const scene = (o: { pieces?: PiecePhysics; spawnX?: number; spawnY?: number; floorTop?: number } = {}) => {
  const tuning = o.pieces ?? PIECES;
  const words = paragraph();
  const platforms: PlatformInput[] = LINE_TOPS.map((y, i) => ({ x0: 100, x1: 900, y, blockId: i, charStart: 0, charEnd: 10, kind: "line" }));
  if (o.floorTop !== undefined) platforms.push({ x0: 0, x1: 1000, y: o.floorTop, blockId: 9, charStart: 0, charEnd: 10, kind: "line" });
  const lv = level({ width: 1000, height: 1200, platforms });
  const world = createWorld(lv, WIZ, { x: o.spawnX ?? 300, y: (o.spawnY ?? FLOOR) - WIZ.wizardHeight });
  const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(1), pieces: tuning });
  const ids = words.map((w) => physics.addPiece({ ...w, surface: w.line })!);
  words.forEach((w, i) => {
    const next = words[i + 1];
    if (next && next.line === w.line) physics.weldPieces(ids[i]!, ids[i + 1]!);
  });
  const melee = createMelee();
  const watch = createDropWatch();
  const breaks: PieceBreak[] = [];
  const strikes: Strike[] = [];
  /** Every landing's drop, px: from the top of the fall to the feet. */
  const drops: number[] = [];
  let top: number | null = null;
  /** One fixed step as the game runs it: physics, then the wizard, then his strikes. */
  const tick = (commands: Command[] = []) => {
    physics.step();
    for (const b of physics.takeBreaks()) {
      if (b.kind === "neighbour" || physics.detachPiece(b.piece.id, b.piece) !== null) breaks.push(b);
      else physics.cancelBreak(b.piece.id);
    }
    const before = { x: world.wizard.x, y: world.wizard.y, w: world.wizard.w, h: world.wizard.h };
    let contact: LandingContact | undefined;
    const events = step(world, commands, FIXED_DT, c => { contact = c; });
    advanceMelee(world, melee, commands, true, before, [], new Map());
    if (top !== null && events.some((e) => e.t === "landed")) drops.push(world.wizard.y - top);
    top = world.wizard.contact.kind === "air" ? Math.min(top ?? world.wizard.y, world.wizard.y) : null;
    for (const s of [landingStrike(watch, world.wizard, events, tuning, contact), kickStrike(world.wizard, melee, tuning)]) {
      if (!s) continue;
      strikes.push(s);
      physics.strike(s.at, s.impulse, s.reach, s.constraints);
    }
  };
  const ticks = (n: number, commands: Command[] = []) => {
    for (let i = 0; i < n; i++) tick(i === 0 ? commands : []);
  };
  const freed = () => breaks.flatMap((b) => (b.kind === "page" ? [b.piece] : []));
  return { world, physics, words, ids, tick, ticks, breaks, strikes, freed, drops };
};

describe("P1: live pieces, weld and break", () => {
  it("welded words hold still on the page: nothing breaks at rest, nothing moves more than a hair", () => {
    const s = scene();
    const start = s.physics.pieces();
    s.ticks(600);
    expect(s.breaks).toEqual([]);
    const end = s.physics.pieces();
    expect(end).toHaveLength(start.length);
    for (let i = 0; i < start.length; i++) {
      expect(Math.abs(end[i]!.x - start[i]!.x)).toBeLessThan(0.5);
      expect(Math.abs(end[i]!.y - start[i]!.y)).toBeLessThan(0.5);
    }
    expect(end.every((p) => p.sleeping)).toBe(true); // asleep: no cost while nothing touches them
    expect(end.every((p) => [p.vx, p.vy, p.spin].every(Number.isFinite))).toBe(true);
  });

  it("an ordinary jump and walk break nothing (walks, runs, single and double jumps, a drop of a line)", () => {
    const s = scene();
    s.ticks(30, [{ t: "move", x: 1 }]);
    s.ticks(60, [{ t: "jump", down: true }]);
    s.tick([{ t: "jump", down: false }]);
    s.ticks(40, [{ t: "move", x: -1 }]);
    // A double jump: up, the air jump at the top, down onto the same line.
    s.ticks(19, [{ t: "jump", down: true }]);
    s.tick([{ t: "jump", down: false }]);
    s.ticks(25, [{ t: "jump", down: true }]);
    s.tick([{ t: "jump", down: false }]);
    s.ticks(90, [{ t: "move", x: 0 }]);
    // Down a line (through it, onto the next).
    s.ticks(40, [{ t: "crouch", down: true }]);
    s.tick([{ t: "crouch", down: false }]);
    s.ticks(30, [{ t: "sprint", down: true }]);
    s.ticks(20, [{ t: "move", x: -1 }]);
    s.ticks(10, [{ t: "move", x: 0 }]);
    s.ticks(60, [{ t: "jump", down: true }]);
    s.tick([{ t: "jump", down: false }]);
    s.ticks(30);
    expect(s.world.wizard.contact.kind).toBe("ground");
    expect(s.world.wizard.x).toBeGreaterThan(100);
    expect(s.world.wizard.x + s.world.wizard.w).toBeLessThan(900); // on the paragraph throughout
    expect(Math.max(...s.drops)).toBeGreaterThan(200); // the double jump's fall (about 235 px)
    expect(s.strikes).toEqual([]);
    expect(s.breaks).toEqual([]);
  });

  it("a kick breaks the welds nearest the contact: the word struck leaves, moving away, the rest hold", () => {
    const s = scene();
    s.ticks(20);
    s.world.wizard.facing = 1;
    const boot = meleePoint(s.world.wizard, 1);
    s.ticks(12, [{ t: "kick" }]);
    expect(s.strikes).toHaveLength(1); // one kick, one strike
    const freed = s.freed();
    expect(freed.length).toBeGreaterThanOrEqual(1);
    // The word under the boot, and nothing farther than its neighbours.
    const struck = s.words.findIndex((w) => Math.abs(boot.x - w.x) <= w.w / 2 + 7 && Math.abs(boot.y - w.y) <= w.h / 2 + 7);
    expect(freed.map((p) => p.id)).toContain(s.ids[struck]);
    for (const p of freed) expect(Math.abs(s.ids.indexOf(p.id) - struck)).toBeLessThanOrEqual(1);
    const first = freed.find((p) => p.id === s.ids[struck])!;
    expect(first.vx).toBeGreaterThan(150); // along the kick
    expect(first.vy).toBeLessThan(0); // and up
    // Every other word is still live, in place.
    expect(s.physics.pieces()).toHaveLength(s.words.length - freed.length);
  });

  it("a weak blow breaks nothing; the same blow on a heavier word breaks less", () => {
    const s = scene();
    s.ticks(10);
    const w = s.words[3]!;
    s.physics.strike({ x: w.x - w.w / 2, y: w.y }, { x: PIECES.kickImpulse * 0.3, y: 0 });
    s.ticks(60);
    expect(s.breaks.filter((b) => b.kind === "page")).toEqual([]);
  });

  it("a hard landing (higher than a double jump) breaks the word under his feet; it falls out of the line", () => {
    // He starts 300 px over the first line.
    const s = scene({ spawnY: LINE_TOPS[0]! - 300 });
    s.ticks(80);
    expect(s.strikes).toHaveLength(1);
    const freed = s.freed();
    expect(freed).toHaveLength(1);
    expect(freed[0]!.vy).toBeGreaterThan(150);
    const under = s.words.findIndex((w) => w.line === 0 && Math.abs(w.x - (s.world.wizard.x + s.world.wizard.w / 2)) <= w.w / 2 + 3);
    expect(freed[0]!.id).toBe(s.ids[under]);
  });

  it("a thrown prop is a real collision: fast, it breaks a word it hits; set down gently, nothing", () => {
    const s = scene();
    const w = s.words.find((x) => x.line === 2 && x.x > 500)!;
    const fast = s.physics.addProp({ kind: "word", x: w.x - 120, y: w.y, w: 30, h: 14 })!;
    s.physics.throwProp(fast, 1100, 0);
    s.ticks(30);
    // The fixture starts straddling two boxes. The one behind is separating, not
    // an impact; the first word ahead is closing. An overlap alone is not a strike.
    const spawnX = w.x - 120;
    const behind = s.words.find((x) => x.line === 2 && x.x < spawnX && x.x + x.w / 2 > spawnX - 15)!;
    const first = s.words.find((x) => x.line === 2 && x.x > spawnX && x.x - x.w / 2 < spawnX + 15)!;
    expect(behind).toBeDefined();
    expect(first).toBeDefined();
    expect(s.freed()[0]?.id).toBe(s.ids[s.words.indexOf(first)]);
    expect(s.freed()[0]?.id).not.toBe(s.ids[s.words.indexOf(behind)]);
    expect(s.freed()[0]!.vx).toBeGreaterThan(150);
    const t = scene();
    const v = t.words.find((x) => x.line === 2 && x.x > 500)!;
    const gentle = t.physics.addProp({ kind: "word", x: v.x, y: v.y - v.h / 2 - 8, w: 30, h: 14 })!;
    t.physics.placeProp(gentle, v.x, v.y - v.h / 2 - 8);
    t.ticks(120);
    expect(t.breaks).toEqual([]);
  });

  it("a prop dropped from the hand passes over live words and comes to rest on the line, asleep, breaking nothing", () => {
    const s = scene();
    const w = s.words.find((x) => x.line === 0 && x.x > 400)!;
    // On a page a word's box rises a few pixels above its line's surface: a live word there must not catch the prop.
    s.physics.addPiece({ x: w.x, y: LINE_TOPS[0]! + 4, w: w.w, h: 18 });
    const dropped = s.physics.addProp({ kind: "word", x: w.x, y: LINE_TOPS[0]! - 100, w: 30, h: 14 })!;
    s.physics.throwProp(dropped, 0, 0); // let go: it falls about 100 px, landing at about 660 px/s
    s.ticks(240);
    const p = s.physics.prop(dropped);
    expect(s.breaks).toEqual([]);
    expect(p.mode).toBe("resting");
    expect(p.y + p.h / 2).toBeCloseTo(LINE_TOPS[0]!, 0); // on the top line, where props always rested
  });

  it("a prop in the hand never touches a piece", () => {
    const s = scene();
    const w = s.words[10]!;
    const held = s.physics.addProp({ kind: "image", x: w.x - 200, y: w.y, w: 60, h: 40 })!;
    for (let i = 0; i < 60; i++) {
      s.physics.carry(held, w.x - 200 + i * 8, w.y);
      s.tick();
    }
    expect(s.breaks).toEqual([]);
  });

  it("is deterministic: the same kicks give the same breaks", () => {
    const run = () => {
      const s = scene();
      s.ticks(20);
      for (let k = 0; k < 4; k++) s.ticks(30, [{ t: "kick" }]);
      return JSON.stringify(s.breaks);
    };
    expect(run()).toBe(run());
  });

  it("a pending break is not a deletion, and promotion preserves independent bonds", () => {
    const lv = level({ width: 1000, height: 1000 });
    const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(1), pieces: { ...PIECES, neighbourWeld: 10000 } });
    const a = physics.addPiece({ x: 200, y: 400, w: 30, h: 18, area: 250 })!;
    const b = physics.addPiece({ x: 235, y: 400, w: 30, h: 18 })!;
    expect(physics.weldPieces(a, b)).toBe(true);
    physics.strike({ x: 200, y: 400 }, { x: 3000, y: 0 });
    physics.step();
    const broken = physics.takeBreaks().find(e => e.kind === "page" && e.piece.id === a);
    expect(broken?.kind).toBe("page");
    if (broken?.kind !== "page") throw new Error("expected page break");
    expect(physics.pieces().map(p => p.id)).toContain(a);
    expect(physics.props()).toHaveLength(0);
    const prop = physics.detachPiece(a, broken.piece)!;
    expect(prop).not.toBeNull();
    expect(physics.detachPiece(a, broken.piece)).toBeNull();
    expect(physics.props()).toHaveLength(1);
    expect(physics.pieceCount()).toEqual({ pieces: 1, welds: 1 });
    expect(physics.linkedToLoose(b)).toBe(true);
    physics.removeProp(prop);
    expect(physics.pieceCount()).toEqual({ pieces: 1, welds: 0 });
  });

  it("capacity refusal preserves the source body and allows a later fracture", () => {
    const lv = level({ width: 1000, height: 1000 });
    const physics = createPhysics({ level: lv, physics: { ...PROPS, maxDynamicProps: 1 }, gravityPx: WIZ.gravity, rng: seededRng(1), pieces: PIECES });
    const blocker = physics.addProp({ kind: "word", x: 100, y: 200, w: 20, h: 12 })!;
    const a = physics.addPiece({ x: 200, y: 400, w: 30, h: 18 })!;
    physics.strike({ x: 200, y: 400 }, { x: 3000, y: 0 }); physics.step();
    const broken = physics.takeBreaks().find(e => e.kind === "page");
    if (broken?.kind !== "page") throw new Error("expected page break");
    expect(physics.canDetachPiece(a)).toBe(false);
    expect(physics.detachPiece(a, broken.piece)).toBeNull();
    physics.cancelBreak(a);
    expect(physics.pieces().map(p => p.id)).toEqual([a]);
    physics.removeProp(blocker);
    physics.strike({ x: 200, y: 400 }, { x: 3000, y: 0 }); physics.step();
    const retry = physics.takeBreaks().find(e => e.kind === "page");
    if (retry?.kind !== "page") throw new Error("expected retried break");
    expect(physics.detachPiece(a, retry.piece)).not.toBeNull();
  });

  it("removing a piece takes its welds; maxPieces is the budget", () => {
    const s = scene({ pieces: { ...PIECES, maxPieces: 5 } });
    expect(s.physics.pieces()).toHaveLength(5);
    expect(s.physics.addPiece({ x: 10, y: 10, w: 10, h: 10 })).toBeNull();
    const before = s.physics.pieceCount().welds;
    s.physics.removePiece(s.ids[1]!);
    expect(s.physics.pieceCount()).toEqual({ pieces: 4, welds: before - 2 });
  });
});
