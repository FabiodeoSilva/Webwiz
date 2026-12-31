// Physics P1 (docs/plans/physics.md) under the laws L1–L8: live words as compound
// bodies. A run of words on a line is one body, one fixture per word, each word
// attached to the page on its own (L3); strikes are records along a path, their
// impulse along the contact normal at the contact point (L4, L5); landings are judged
// before they resolve (L6).
import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng, type Command } from "@webwiz/protocol";
import {
  FIXED_DT,
  GROUND_KICK,
  advanceMelee,
  createDropWatch,
  createLandingJudge,
  createMelee,
  createPhysics,
  defaultMatterMaterial,
  createWorld,
  kickRecord,
  resetDrop,
  step,
  watchDrop,
  type FractureGate,
  type NewAtom,
  type PieceEvent,
  type PlatformInput,
  type StrikeRecord,
  type StrikeResult,
} from "../src/index.js";
import { TUNING, level } from "./support/movement.js";
import { fractureCensus, type CensusBody } from "./support/fracture-census.js";

// The tests' own numbers (sim takes content's as input), equal to content's defaults today.
const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const PIECES: PiecePhysics = {
  maxPieces: 200,
  zoneHalfW: 260,
  zoneHalfH: 120,
  zoneMovePx: 80,
  attachSpeed: 900,
  cohesionSpeed: 450,
  minAreaPx2: 720,
  neighbourGapEm: 1,
  kickMass: 2,
  kickSpeed: 700,
  kickLift: 0.35,
  kickReachPx: 7,
  strikeRestitution: 0.2,
  strikeFriction: 0.6,
  hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6,
};
const DENSITY = PROPS.density.word;
// The wizard as the game has him: 54 px wide, one air jump.
const WIZ = { ...TUNING, wizardWidth: 54, airJumps: 1 };

/** A paragraph: seven lines 22 px apart, words 18 px tall, widths in a fixed cycle, 6 px apart, from x 100 to 900. */
const LINE_TOPS = [400, 422, 444, 466, 488, 510, 532];
const WIDTHS = [28, 44, 36, 60, 22, 50, 40];
type Word = NewAtom & { line: number };
const paragraph = (widths = WIDTHS, wordTop = 2): Word[] => {
  const out: Word[] = [];
  LINE_TOPS.forEach((top, line) => {
    let x = 100;
    for (let i = 0; x < 900; i++) {
      const w = widths[(i + line) % widths.length]!;
      out.push({ key: `${line}:${i}`, line, x: x + w / 2, y: top + wordTop + 9, w, h: 18 });
      x += w + 6;
    }
  });
  return out;
};
const FLOOR = LINE_TOPS[4]!; // he stands on the fifth line

/** A gate that lets everything through but these keys, with this budget (decision record, finding 1). */
const gateOf = (o: { deny?: readonly string[]; bodies?: number; atoms?: number } = {}): FractureGate => {
  const deny = new Set(o.deny ?? []);
  return { admissible: { has: (k: string) => !deny.has(k) }, budget: { bodies: o.bodies ?? Infinity, atoms: o.atoms ?? Infinity } };
};

const scene = (o: { pieces?: PiecePhysics; spawnX?: number; spawnY?: number; widths?: number[]; wordTop?: number; gate?: () => FractureGate } = {}) => {
  const tuning = o.pieces ?? PIECES;
  const words = paragraph(o.widths, o.wordTop);
  const platforms: PlatformInput[] = LINE_TOPS.map((y, i) => ({ x0: 100, x1: 900, y, blockId: i, charStart: 0, charEnd: 10, kind: "line" }));
  const lv = level({ width: 1000, height: 1200, platforms });
  const world = createWorld(lv, WIZ, { x: o.spawnX ?? 300, y: (o.spawnY ?? FLOOR) - WIZ.wizardHeight });
  const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(1), pieces: tuning });
  const gate = () => o.gate?.() ?? gateOf();
  // One compound per line: every word on it, 6 px apart (under an em).
  const lines = LINE_TOPS.map((_, line) => physics.addCompound(words.filter((w) => w.line === line)));
  const byKey = new Map(words.map((w) => [w.key, w]));
  const events: PieceEvent[] = [];
  const holes: string[] = [];
  let nextHole = 1;
  /** As the game does (L2): what came off the page leaves a hole in the level the same step. */
  const settle = () => {
    for (const e of physics.takeEvents()) {
      events.push(e);
      if (e.kind !== "loose") continue;
      for (const key of e.atoms) {
        const w = byKey.get(key)!;
        lv.addHole(nextHole++, [{ x: w.x - w.w / 2, y: w.y - w.h / 2, w: w.w, h: w.h }]);
        holes.push(key);
      }
    }
  };
  const melee = createMelee();
  const watch = createDropWatch();
  world.judge = createLandingJudge({ world, physics: { strike: (r) => physics.strike(r, gate()) }, watch, pieces: tuning, wordDensity: DENSITY, onLoose: settle });
  const kicks: StrikeResult[] = [];
  const landed: number[] = [];
  /** Every landing's drop, px: from the top of the fall to the feet. */
  const drops: number[] = [];
  let top: number | null = null;
  let steps = 0;
  /** One fixed step as the game runs it: physics, then the wizard (his landings judged inside), then his kick. */
  const tick = (commands: Command[] = []) => {
    steps++;
    physics.step(gate());
    settle();
    world.surfaces = physics.surfaces();
    const before = { x: world.wizard.x, y: world.wizard.y, w: world.wizard.w, h: world.wizard.h };
    const stepped = step(world, commands, FIXED_DT);
    advanceMelee(world, melee, commands, true, before, [], new Map());
    if (stepped.some((e) => e.t === "landed")) {
      landed.push(steps);
      if (top !== null) drops.push(world.wizard.y - top);
    }
    top = world.wizard.contact.kind === "air" ? Math.min(top ?? world.wizard.y, world.wizard.y) : null;
    watchDrop(watch, world.wizard);
    const kick = kickRecord(world.wizard, melee, tuning);
    if (kick) {
      kicks.push(physics.strike(kick, gate()));
      settle();
    }
  };
  const ticks = (n: number, commands: Command[] = []) => {
    for (let i = 0; i < n; i++) tick(i === 0 ? commands : []);
  };
  const loose = () => events.flatMap((e) => (e.kind === "loose" ? [e] : []));
  return { lv, world, physics, words, byKey, lines, tick, ticks, events, loose, holes, kicks, landed, drops, settle, gate, steps: () => steps };
};
type Scene = ReturnType<typeof scene>;
type PieceHit = Extract<StrikeResult, { hit: "piece" }>;

/** A strike as a test throws it: from `from` to `to`, at `speed` along that line, with `mass`. */
const blow = (from: { x: number; y: number }, to: { x: number; y: number }, speed: number, mass: number): StrikeRecord => {
  const d = Math.hypot(to.x - from.x, to.y - from.y);
  return { from, to, v: { x: ((to.x - from.x) / d) * speed, y: ((to.y - from.y) / d) * speed }, mass };
};

/** L1 and L3 at one moment: every word in exactly one compound, rigid, and holes only under loose words. */
const checkLaws = (s: Scene) => {
  const { attached, loose } = s.physics.compounds();
  const looseIds = new Set(loose);
  const census: CensusBody[] = [];
  for (const id of [...attached, ...loose]) {
    const atoms = s.physics.atoms(id);
    census.push({ id, loose: looseIds.has(id), atoms: atoms.map((a) => a.key) });
    // Rigid (L3): neighbouring atoms keep the page's spacing. O(1) source
    // lookups rather than searching the entire paragraph for each atom.
    for (let i = 1; i < atoms.length; i++) {
      const pa = s.byKey.get(atoms[i - 1]!.key);
      const pb = s.byKey.get(atoms[i]!.key);
      if (!pa || !pb) continue; // the identity census below reports it explicitly
      const now = Math.hypot(atoms[i]!.x - atoms[i - 1]!.x, atoms[i]!.y - atoms[i - 1]!.y);
      expect(Math.abs(now - Math.hypot(pb.x - pa.x, pb.y - pa.y))).toBeLessThan(0.01);
    }
    if (looseIds.has(id)) expect(atoms.every((a) => !a.attached)).toBe(true);
  }
  // L1/L2: exact set, multiplicity, both directions of mask coverage, and
  // event-to-body ownership, including the child of a split.
  expect(fractureCensus([...s.byKey.keys()], census, s.holes, s.events)).toEqual([]);
  const props = new Set(s.physics.props().map((p) => p.id));
  for (const id of loose) expect(props.has(id), `loose body ${id} not a prop`).toBe(true);
  for (const id of attached) expect(props.has(id), `attached body ${id} also a prop`).toBe(false);
};

describe("P1 under the laws: live words as compound bodies", () => {
  it("attached words hold still, cost nothing at rest, and the paragraph keeps every word", () => {
    const s = scene();
    const before = s.lines.flatMap((id) => s.physics.atoms(id!));
    s.ticks(600);
    expect(s.events).toEqual([]);
    expect(s.lines.flatMap((id) => s.physics.atoms(id!))).toEqual(before);
    expect(s.physics.pieceCount()).toEqual({ atoms: s.words.length, attached: LINE_TOPS.length, loose: 0 });
    expect(s.physics.previewPaths()).toEqual([]); // p1 matter: progressive, no preview path
    checkLaws(s);
  });

  it("an ordinary jump, walk, sprint and drop of a line break nothing (L4, L6: a sprint across a word isn't a landing)", () => {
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
    expect(Math.max(...s.drops)).toBeGreaterThan(200); // the double jump's fall (about 235 px)
    expect(s.events).toEqual([]);
    checkLaws(s);
  });

  it("law test 2 (L2): a breaking word keeps its body id, pose and velocity across the frame its hole opens", () => {
    const s = scene();
    const w = s.words.find((x) => x.line === 2 && x.x > 500)!;
    const line = s.lines[2]!;
    const before = s.physics.atoms(line).find((a) => a.key === w.key)!;
    // From the gap before it (the word before ends 6 px to its left).
    const r = s.physics.strike(blow({ x: w.x - w.w / 2 - 3, y: w.y }, { x: w.x, y: w.y }, 1400, 6));
    expect(r.hit).toBe("piece");
    const id = (r as PieceHit).loose!;
    expect(id).not.toBeNull();
    s.settle();
    // The id that came off is the id it had on the page: the struck run kept the body.
    expect(s.loose()).toEqual([{ kind: "loose", id, atoms: s.physics.atoms(id).map((a) => a.key) }]);
    const at = s.physics.atoms(id).find((a) => a.key === w.key)!;
    expect(at.x).toBeCloseTo(before.x, 6); // where it was, to the micro-pixel
    expect(at.y).toBeCloseTo(before.y, 6);
    expect(at.angle).toBeCloseTo(0, 6);
    // Its hole opened the same step, under exactly its words.
    expect([...s.holes].sort()).toEqual(s.physics.atoms(id).map((a) => a.key).sort());
    // A prop now, moving away from the blow; the next step continues that motion, nothing restarts it.
    const p0 = s.physics.prop(id);
    expect(p0.vx).toBeGreaterThan(100);
    s.tick();
    const p1 = s.physics.prop(id);
    expect(p1.x - p0.x).toBeCloseTo(p0.vx * FIXED_DT, 0);
    checkLaws(s);
  });

  it("law test 3 (L3): freeing a two-word compound from the page keeps it one body", () => {
    const s = scene();
    const id = s.physics.addCompound([
      { key: "a", x: 330, y: 300, w: 40, h: 18 },
      { key: "b", x: 370, y: 300, w: 40, h: 18 },
    ])!;
    // Two light blows from above, on a's far end and on b beside the boundary: each cracks its word's attachment
    // and passes too little on to cut the boundary. With the second, nothing holds it to the page: it comes off
    // whole, falls, and lands on the line below still one body.
    const first = s.physics.strike(blow({ x: 314, y: 280 }, { x: 314, y: 300 }, 500, 1)) as PieceHit;
    expect(first.loose).toBeNull();
    expect(s.physics.atoms(id).map((a) => a.attached)).toEqual([false, true]);
    const r = s.physics.strike(blow({ x: 352, y: 280 }, { x: 352, y: 300 }, 500, 1));
    expect(r.hit).toBe("piece");
    expect((r as PieceHit).loose).toBe(id);
    const events = s.physics.takeEvents();
    expect(events.filter((e) => e.kind === "loose")).toEqual([{ kind: "loose", id, atoms: ["a", "b"] }]);
    expect(events.filter((e) => e.kind === "cut" || e.kind === "split")).toEqual([]);
    expect(s.physics.props().filter((p) => p.id === id)).toHaveLength(1);
    for (let i = 0; i < 90; i++) {
      s.physics.step();
      const [a, b] = s.physics.atoms(id);
      expect(Math.hypot(b!.x - a!.x, b!.y - a!.y)).toBeCloseTo(40, 6); // rigid: one body, not two joined
    }
    expect(s.physics.takeEvents().filter((e) => e.kind === "split")).toEqual([]);
  });

  it("law test 4 (L4): a side kick on a word's end spins it; square on its middle, it doesn't", () => {
    const spin = (dy: number) => {
      const s = scene();
      const id = s.physics.addCompound([{ key: "w", x: 400, y: 300, w: 60, h: 18 }])!;
      // Sideways into its end face, dy px off its middle.
      const r = s.physics.strike(blow({ x: 340, y: 300 + dy }, { x: 372, y: 300 + dy }, 1400, 6)) as PieceHit;
      expect(r.loose).toBe(id);
      s.physics.step();
      return { spin: s.physics.prop(id).angle, at: r.at };
    };
    const off = spin(-7);
    expect(off.at.x).toBeCloseTo(370, 6); // on the end face
    expect(off.at.y).toBeCloseTo(293, 6); // where the blow met it, not its middle
    expect(Math.abs(off.spin)).toBeGreaterThan(0.01);
    expect(Math.abs(spin(0).spin)).toBeLessThan(1e-6);
  });

  it("law test 5 (L5): a kick through a solid hits the solid; the word behind it stays", () => {
    const kick = (solid: boolean) => {
      const s = scene();
      s.physics.addCompound([{ key: "w", x: 400, y: 300, w: 60, h: 18 }]);
      if (solid) s.lv.addSolids([{ x: 355, y: 270, w: 6, h: 60, blockId: 20 }]);
      const r = s.physics.strike(blow({ x: 340, y: 300 }, { x: 380, y: 300 }, 1400, 6));
      return { hit: r.hit, events: s.physics.takeEvents() };
    };
    const blocked = kick(true);
    expect(blocked.hit).toBe("solid");
    expect(blocked.events).toEqual([]);
    // Without the solid, the same kick takes the word.
    const open = kick(false);
    expect(open.hit).toBe("piece");
    expect(open.events.some((e) => e.kind === "loose")).toBe(true);
  });

  it("law test 6 (L6): a hard landing that breaks the support fires no landed event, refills no air jump, and lands on the line below", () => {
    // Wide words and weak cohesion: the word under his feet goes alone, leaving a hole he falls through.
    // A 60 px hard landing, and a 400 px fall onto the top line.
    const s = scene({ spawnX: 480, spawnY: LINE_TOPS[0]! - 400, widths: [90], pieces: { ...PIECES, cohesionSpeed: 50, hardLandingDropPx: 60 } });
    s.world.wizard.airJumpsLeft = 0; // spent, as after a double jump
    for (let i = 0; i < 120 && s.loose().length === 0; i++) s.tick();
    const broke = s.steps();
    expect(s.loose().length).toBeGreaterThan(0);
    // The step its support broke: no landing, no air jump back, still falling.
    expect(s.landed).not.toContain(broke);
    expect(s.world.wizard.airJumpsLeft).toBe(0);
    expect(s.world.wizard.contact.kind).toBe("air");
    s.ticks(30);
    expect(s.world.wizard.contact.kind).toBe("ground");
    expect(s.world.wizard.y + s.world.wizard.h).toBe(LINE_TOPS[1]); // the line below
    expect(s.world.wizard.airJumpsLeft).toBe(WIZ.airJumps);
    checkLaws(s);
  });

  describe("no room for another loose piece (architect, ruling 3: none past 30 drawn props)", () => {
    it("the landing that breaks the support in law test 6 lands as on a solid: nothing cracks, he lands on the top line", () => {
      const s = scene({ spawnX: 480, spawnY: LINE_TOPS[0]! - 400, widths: [90], pieces: { ...PIECES, cohesionSpeed: 50, hardLandingDropPx: 60 }, gate: () => gateOf({ bodies: 0 }) });
      for (let i = 0; i < 120 && s.world.wizard.contact.kind !== "ground"; i++) s.tick();
      s.settle(); // the landing's events, struck inside the last step
      expect(s.world.wizard.contact.kind).toBe("ground");
      expect(s.world.wizard.y + s.world.wizard.h).toBe(LINE_TOPS[0]);
      expect(s.loose()).toEqual([]);
      expect(s.events.filter((e) => e.kind === "cracked" || e.kind === "cut")).toEqual([]);
      checkLaws(s);
    });

    it("a kick that would free a word takes the whole blow, as a solid; with room, the same kick frees it", () => {
      const kickOnce = (room: boolean) => {
        const s = scene();
        const w = s.words.find((x) => x.key === "4:1")!;
        const r = s.physics.strike(blow({ x: w.x - w.w / 2 - 30, y: w.y }, { x: w.x, y: w.y }, 900, 20), gateOf({ bodies: room ? 30 : 0 }));
        s.settle();
        return { r, loose: s.loose(), events: s.events };
      };
      const free = kickOnce(true).r;
      if (free.hit !== "piece") throw new Error(`the kick hit ${free.hit}`);
      expect(free.loose).not.toBeNull();
      const solid = kickOnce(false);
      const r = solid.r;
      if (r.hit !== "piece") throw new Error(`the kick hit ${r.hit}`);
      expect(r.loose).toBeNull();
      expect(r.taken).toBeCloseTo(Math.hypot(r.impulse.x, r.impulse.y));
      expect(solid.loose).toEqual([]);
      expect(solid.events).toEqual([]);
    });
  });

  describe("A1: atomic fracture (decision record, finding 1): the engine commits a break only over admissible atoms it has the budget for", () => {
    /** The kick into word 4:1 from the left, hard: what comes off, with nothing refused. */
    const kick = (s: Scene) => {
      const w = s.words.find((x) => x.key === "4:1")!;
      return blow({ x: w.x - w.w / 2 - 30, y: w.y }, { x: w.x, y: w.y }, 900, 20);
    };
    const freed = () => {
      const s = scene();
      const r = s.physics.strike(kick(s), gateOf()) as PieceHit;
      s.settle();
      return { r, atoms: s.loose().flatMap((e) => e.atoms) };
    };

    it("one atom of the run that would come off not admissible: the strike resolves as on solid, nothing cracks, cuts or comes off", () => {
      const base = freed();
      expect(base.r.loose).not.toBeNull();
      expect(base.atoms.length).toBeGreaterThan(0);
      for (const key of base.atoms) {
        const s = scene();
        const r = s.physics.strike(kick(s), gateOf({ deny: [key] }));
        s.settle();
        if (r.hit !== "piece") throw new Error(`the kick hit ${r.hit}`);
        expect(r.loose, `denied ${key}`).toBeNull();
        expect(r.taken).toBeCloseTo(Math.hypot(r.impulse.x, r.impulse.y));
        expect(s.events, `denied ${key}`).toEqual([]);
        expect(s.physics.compounds().loose).toEqual([]);
        expect(s.physics.atoms(s.lines[4]!).every((a) => a.attached)).toBe(true);
      }
      // A word the blow never reaches, refused: changes nothing.
      const s = scene();
      const r = s.physics.strike(kick(s), gateOf({ deny: ["0:0"] })) as PieceHit;
      s.settle();
      expect(s.loose().flatMap((e) => e.atoms)).toEqual(base.atoms);
      expect(r.loose).not.toBeNull();
    });

    it("the budget covers the whole compound or nothing comes off: atoms one short, or no body left, and it's solid", () => {
      const n = freed().atoms.length;
      const off = (bodies: number, atoms: number) => {
        const s = scene();
        const r = s.physics.strike(kick(s), gateOf({ bodies, atoms })) as PieceHit;
        s.settle();
        return { loose: r.loose, events: s.events.length };
      };
      expect(off(1, n - 1)).toEqual({ loose: null, events: 0 });
      expect(off(0, n)).toEqual({ loose: null, events: 0 });
      expect(off(1, n).loose).not.toBeNull();
    });

    it("reserves every source rectangle before the compound breaks; missing cost fails closed", () => {
      const keys = freed().atoms;
      const costs = new Map(keys.map((key, i) => [key, i + 1]));
      const total = [...costs.values()].reduce((a, b) => a + b, 0);
      const strike = (rects: number, rectsByAtom: ReadonlyMap<string, number>) => {
        const s = scene();
        const r = s.physics.strike(kick(s), { admissible: { has: () => true }, budget: { bodies: 1, atoms: keys.length, rects }, rectsByAtom }) as PieceHit;
        s.settle();
        return { loose: r.loose, events: s.events, atoms: s.loose().flatMap((e) => e.atoms) };
      };
      expect(strike(total - 1, costs)).toEqual({ loose: null, events: [], atoms: [] });
      expect(strike(total, new Map())).toEqual({ loose: null, events: [], atoms: [] });
      expect(strike(total, new Map([...costs].map(([key]) => [key, 0])))).toEqual({ loose: null, events: [], atoms: [] });
      expect(strike(total, costs).atoms).toEqual(keys);
    });

    it("a landing on a word that isn't admissible is judged on solid: he lands on it, an air jump back, nothing breaks", () => {
      const s = scene({ spawnX: 480, spawnY: LINE_TOPS[0]! - 400, widths: [90], pieces: { ...PIECES, cohesionSpeed: 50, hardLandingDropPx: 60 }, gate: () => ({ admissible: new Set<string>(), budget: { bodies: Infinity, atoms: Infinity } }) });
      s.world.wizard.airJumpsLeft = 0;
      for (let i = 0; i < 120 && s.world.wizard.contact.kind !== "ground"; i++) s.tick();
      s.settle();
      expect(s.world.wizard.contact.kind).toBe("ground");
      expect(s.world.wizard.y + s.world.wizard.h).toBe(LINE_TOPS[0]);
      expect(s.world.wizard.airJumpsLeft).toBe(WIZ.airJumps);
      expect(s.events).toEqual([]);
      checkLaws(s);
    });

    it("glyph-sized compounds break without losing or duplicating letters", () => {
      const s = scene({ pieces: { ...PIECES, minAreaPx2: 120, maxSpinRadS: 8 } });
      const id = s.physics.addCompound([
        { key: "M", x: 330, y: 300, w: 12, h: 18 },
        { key: "x", x: 340, y: 300, w: 8, h: 18 },
        { key: "i", x: 346, y: 300, w: 4, h: 18 },
      ])!;
      const hit = s.physics.strike(blow({ x: 318, y: 300 }, { x: 330, y: 300 }, 700, 2));
      expect(hit.hit).toBe("piece");
      expect(s.physics.compounds().loose.length).toBeGreaterThan(0);
      for (let i = 0; i < 60; i++) s.physics.step(gateOf());
      const ids = s.physics.compounds();
      const letters = [...ids.attached, ...ids.loose].flatMap((body) => s.physics.atoms(body)).filter((a) => ["M", "x", "i"].includes(a.key));
      expect(letters.map((a) => a.key).sort()).toEqual(["M", "i", "x"]);
      expect(s.physics.atoms(id).length).toBeGreaterThan(0);
    });

    it("a tilted glyph compound that lands hard sheds at its loaded end; set down, flat or free-falling, it stays whole", () => {
      // P3 B2 (architect, on #327): bonds fail by bending or by impact, never by steady contact
      // under load. Set down 0.5 px over the floor it closes far under hitSpeedMin, a resting
      // load, and holds; dropped from `drop` px it lands as an impact.
      const run = (angle: number, contact: boolean, bodies = Infinity, slip = true, drop = 0.5) => {
        const s = scene({ pieces: { ...PIECES, minAreaPx2: 120, maxSpinRadS: 8, ...(slip ? { looseAxialSpeed: 32 } : {}) } });
        const keys = ["a", "b", "c", "d"];
        const id = s.physics.addCompound(keys.map((key, i) => ({ key, x: 330 + i * 8, y: 300, w: 8, h: 18 })))!;
        // Crack the four attachments without tearing the joins.
        for (let i = 0; i < keys.length; i++) s.physics.strike(blow({ x: 330 + i * 8, y: 280 }, { x: 330 + i * 8, y: 300 }, 100, 1));
        expect(s.physics.compounds().loose).toContain(id);
        expect(s.physics.atoms(id).map((a) => a.key)).toEqual(keys);
        s.physics.takeEvents();
        const extent = Math.abs(Math.sin(angle)) * 16 + Math.abs(Math.cos(angle)) * 9;
        s.physics.placeProp(id, 500, (contact ? 400 : 100) - extent - drop, angle);
        let first: string[] | undefined;
        for (let i = 0; i < 12 + Math.ceil(drop / 8); i++) {
          s.physics.step(gateOf({ bodies, atoms: 0 }));
          for (const e of s.physics.takeEvents()) if (e.kind === "split" && !first) first = e.atoms;
        }
        const letters = s.physics.compounds().loose.flatMap((body) => s.physics.atoms(body)).map((a) => a.key).sort();
        expect(letters).toEqual(keys);
        return first;
      };
      expect(run(0, true)).toBeUndefined();
      expect(run(1.15, false)).toBeUndefined();
      expect(run(1.15, true, 0)).toBeUndefined();
      expect(run(1.15, true, Infinity, false)).toBeUndefined();
      expect(run(1.15, true)).toBeUndefined(); // set down: a resting load
      expect(run(-1.15, true)).toBeUndefined();
      // Dropped from 60 px it lands hard: an impact still splits letters at the loaded end.
      expect(run(1.15, true, Infinity, true, 60)).toEqual(["d"]);
      expect(run(-1.15, true, Infinity, true, 60)).toEqual(["b", "c", "d"]);
      expect(run(1.15, true, Infinity, false, 60)).toBeUndefined();
      expect(run(1.15, true, 0, true, 60)).toBeUndefined();
    });

    it("a one-pixel rule breaks into exactly three bodies under a blow a two-pixel rule survives", () => {
      const run = (h: number, bodies = Infinity, deny: string[] = []) => {
        const s = scene({ pieces: { ...PIECES, minAreaPx2: 120 } });
        const base = defaultMatterMaterial(PROPS, { ...PIECES, minAreaPx2: 120 });
        const material = { ...base, attachmentFloorKg: base.attachmentFloorKg * h, bondFloorKg: 0 };
        const id = s.physics.addCompound([0, 1, 2].map((i) => ({ key: `r${i}`, x: 330 + i * 24, y: 300, w: 24, h, material })), undefined,
          { fracture: { mode: "shatter", count: 3, threshold: { basis: "contact-attachment" } }, propKind: "word" })!;
        const hit = s.physics.strike(blow({ x: 354, y: 280 }, { x: 354, y: 301 }, 95, 1), gateOf({ bodies, deny }));
        expect(hit.hit).toBe("piece");
        const events = s.physics.takeEvents();
        const ids = s.physics.compounds().loose;
        const atomKeys = ids.flatMap((body) => s.physics.atoms(body).map((a) => a.key)).sort();
        if (ids.length) {
          expect(ids).toContain(id);
          expect(ids.every((body) => s.physics.atoms(body).length === 1)).toBe(true);
          expect(events.filter((e) => e.kind === "loose").map((e) => e.batch)).toEqual([id,id,id]);
          expect(s.physics.atoms(id)[0]!.key).toBe("r1");
        } else expect(s.physics.atoms(id).map((a) => a.attached)).toEqual([true,true,true]);
        return { loose: ids.length, keys: atomKeys, cuts: events.filter((e) => e.kind === "cut").length };
      };
      expect(run(1)).toEqual({ loose: 3, keys: ["r0","r1","r2"], cuts: 2 });
      expect(run(2)).toEqual({ loose: 0, keys: [], cuts: 0 });
      expect(run(1, 2)).toEqual({ loose: 0, keys: [], cuts: 0 });
      expect(run(1, Infinity, ["r2"])).toEqual({ loose: 0, keys: [], cuts: 0 });
    });

    it("a split takes a body from the budget: with none left, the loose compound stays whole", () => {
      const splits = (bodies: number) => {
        const s = scene();
        const id = s.physics.addCompound([
          { key: "a", x: 330, y: 300, w: 40, h: 18 },
          { key: "b", x: 370, y: 300, w: 40, h: 18 },
        ])!;
        // Loose whole (law test 3's two light blows), then dropped onto a word's corner from high up.
        s.physics.strike(blow({ x: 314, y: 280 }, { x: 314, y: 300 }, 500, 1));
        s.physics.strike(blow({ x: 352, y: 280 }, { x: 352, y: 300 }, 500, 1));
        expect(s.physics.compounds().loose).toContain(id);
        s.physics.placeProp(id, 120, 200);
        s.physics.throwProp(id, 0, 1400);
        let n = 0;
        for (let i = 0; i < 120; i++) {
          s.physics.step({ ...gateOf({ bodies, atoms: 0 }), budget: { bodies, atoms: 0, rects: 0 } });
          n += s.physics.takeEvents().filter((e) => e.kind === "split").length;
        }
        return n;
      };
      expect(splits(Infinity)).toBeGreaterThan(0);
      expect(splits(0)).toBe(0);
    });

    it("reattach (the abort path): a loose compound is welded back at its home pose, its atoms attached, no longer a prop", () => {
      const s = scene();
      const r = s.physics.strike(kick(s), gateOf()) as PieceHit;
      const id = r.loose!;
      expect(id).not.toBeNull();
      const home = s.physics.atoms(id).map((a) => ({ key: a.key, x: a.x, y: a.y }));
      for (let i = 0; i < 30; i++) s.physics.step(gateOf());
      expect(s.physics.atoms(id).some((a, i) => Math.hypot(a.x - home[i]!.x, a.y - home[i]!.y) > 1)).toBe(true); // it moved
      const before = s.physics.pieceCount();
      expect(s.physics.reattach(id)).toBe(true);
      expect(s.physics.compounds().loose).not.toContain(id);
      expect(s.physics.compounds().attached).toContain(id);
      expect(s.physics.props().map((p) => p.id)).not.toContain(id);
      const now = s.physics.atoms(id);
      expect(now.map((a) => a.key)).toEqual(home.map((a) => a.key));
      for (const [i, a] of now.entries()) {
        expect(a.x).toBeCloseTo(home[i]!.x, 6);
        expect(a.y).toBeCloseTo(home[i]!.y, 6);
        expect(a.angle).toBe(0);
        expect(a.attached).toBe(true);
      }
      expect(s.physics.pieceCount()).toEqual({ atoms: before.atoms + now.length, attached: before.attached + 1, loose: before.loose - 1 });
      expect(s.physics.reattach(id)).toBe(false); // attached already
      expect(s.physics.takeEvents().filter((e) => e.kind === "loose")).toHaveLength(1); // the kick's only
    });
  });

  describe("judged ledge catches and collapses (ported from the closed #155–#156 stack, each planted)", () => {
    // Wide words and weak cohesion, as in law test 6: the struck word goes alone.
    const weak = { ...PIECES, cohesionSpeed: 50, hardLandingDropPx: 60 };
    /** He falls beside a line's end, his top `drop` px above it, with nothing pressed. */
    const besideEnd = (side: -1 | 1, drop: number, pieces = weak) => {
      const s = scene({ widths: [90], pieces, spawnX: side === 1 ? 100 - WIZ.wizardWidth - 2 : 902 });
      Object.assign(s.world.wizard, { y: LINE_TOPS[0]! - drop, vx: 0, vy: 0 });
      s.world.wizard.airJumpsLeft = 0;
      return s;
    };
    const endWord = (side: -1 | 1) => (side === 1 ? "0:0" : "0:8");

    for (const side of [1, -1] as const) {
      it(`a hard catch on a line's ${side === 1 ? "left" : "right"} end breaks its end word: no hang there, no air jump back, still falling`, () => {
        const s = besideEnd(side, 400);
        let caughtTop = false;
        for (let i = 0; i < 60 && !s.loose().some((e) => e.atoms.includes(endWord(side))); i++) {
          s.tick();
          const c = s.world.wizard.contact;
          if (c.kind === "ledge" && c.corner.y === LINE_TOPS[0]) caughtTop = true;
        }
        expect(s.loose().some((e) => e.atoms.includes(endWord(side)))).toBe(true);
        expect(caughtTop).toBe(false); // the top line's end never held him
        const c = s.world.wizard.contact;
        expect(c.kind === "ledge" && c.corner.y === LINE_TOPS[0]).toBe(false);
        expect(s.world.wizard.airJumpsLeft).toBe(0); // a catch that broke gives nothing back
        checkLaws(s);
      });
    }

    it("an ordinary catch (a short fall) holds and breaks nothing", () => {
      for (const side of [1, -1] as const) {
        const s = besideEnd(side, 60, PIECES);
        for (let i = 0; i < 60 && s.world.wizard.contact.kind !== "ledge"; i++) s.tick();
        const c = s.world.wizard.contact;
        expect(c.kind === "ledge" && c.corner.y === LINE_TOPS[0] && c.side === side).toBe(true);
        expect(s.loose()).toEqual([]);
      }
    });

    it("a landing on a prop asks the judge nothing and gives the prop no impulse (ADR-029, decisions 5 and 7)", () => {
      const lv = level({ width: 1000, height: 1200 });
      const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(1), pieces: weak });
      const id = physics.addProp({ kind: "word", x: 300, y: 410, w: 160, h: 20 })!;
      physics.throwProp(id, 0, 0);
      const world = createWorld(lv, WIZ, { x: 300 - WIZ.wizardWidth / 2, y: 0 });
      world.surfaces = physics.surfaces();
      const watch = createDropWatch(), contacts: StrikeRecord[] = [];
      world.judge = createLandingJudge({ world, watch, pieces: weak, wordDensity: DENSITY,
        physics: { strike: r => { contacts.push(r); return physics.strike(r); } },
        onLoose: () => { throw new Error("a dynamic support cannot detach"); } });
      for (let i = 0; i < 120 && world.wizard.contact.kind !== "ground"; i++) {
        step(world, [], FIXED_DT);
        watchDrop(watch, world.wizard);
      }
      expect(contacts).toHaveLength(0);
      expect(world.wizard.contact).toMatchObject({ kind: "ground", surface: { kind: "prop", id } });
      expect(physics.prop(id).vy).toBe(0);
    });

    it("lets a hard landing strike attached material on its own solid face", () => {
      const lv = level({ solids: [{ x: 100, y: 400, w: 500, h: 40, blockId: 0 }] });
      const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(1), pieces: weak });
      physics.addCompound([{ key: "face", x: 300, y: 410, w: 80, h: 20, sourceSolid: 0 }]);
      const hit = physics.strike({ from: { x: 300, y: 398 }, to: { x: 300, y: 406 },
        v: { x: 0, y: 1500 }, mass: 20, supportSolid: 0 });
      expect(hit).toMatchObject({ hit: "piece", atom: "face" });
    });

    it("judges the contacted solid but never detaches another source at that face", () => {
      const lv = level({ width: 1000, height: 1200, platforms: [],
        solids: [{ x: 100, y: 400, w: 500, h: 40, blockId: 0 }] });
      const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(1), pieces: weak });
      physics.addCompound([{ key: "unrelated", x: 300, y: 407, w: 100, h: 18 }]);
      const world = createWorld(lv, WIZ, { x: 300 - WIZ.wizardWidth / 2, y: 0 });
      const watch = createDropWatch();
      const contacts: StrikeRecord[] = [];
      world.judge = createLandingJudge({ world, watch, pieces: weak, wordDensity: DENSITY,
        physics: { strike: r => { contacts.push(r); return physics.strike(r); } },
        onLoose: () => { throw new Error("unrelated source broke"); } });
      for (let i = 0; i < 120 && world.wizard.contact.kind !== "ground"; i++) {
        step(world, [], FIXED_DT);
        watchDrop(watch, world.wizard);
      }
      expect(contacts).toMatchObject([{ supportSolid: 0 }]);
      expect(world.wizard.contact).toMatchObject({ kind: "ground", surface: { kind: "solid", id: 0 } });
    });

    it("a narrow hole leaves support: the word under the middle of his feet breaks and he lands on the rest of the line", () => {
      // Words 22 px wide under his 54 px feet: the struck one goes, its neighbours hold him.
      const s = scene({ widths: [22], spawnX: 200, spawnY: LINE_TOPS[0]! - 400, pieces: { ...weak, maxPieces: 400 } });
      for (let i = 0; i < 120 && s.loose().length === 0; i++) s.tick();
      expect(s.loose().length).toBeGreaterThan(0);
      for (let i = 0; i < 5 && s.world.wizard.contact.kind !== "ground"; i++) s.tick();
      expect(s.world.wizard.contact.kind).toBe("ground");
      expect(s.world.wizard.y + s.world.wizard.h).toBe(LINE_TOPS[0]); // the same line, either side of the hole
      checkLaws(s);
    });

    it("another line at the same height still holds him when the one struck breaks", () => {
      const lv = level({
        width: 1000,
        height: 1200,
        platforms: [
          { x0: 100, x1: 300, y: 400, blockId: 0, charStart: 0, charEnd: 10, kind: "line" },
          { x0: 300, x1: 600, y: 400, blockId: 1, charStart: 0, charEnd: 10, kind: "line" },
          { x0: 100, x1: 900, y: 700, blockId: 2, charStart: 0, charEnd: 10, kind: "line" },
        ],
      });
      const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(1), pieces: weak });
      physics.addCompound([{ key: "w", x: 260, y: 411, w: 80, h: 18 }]); // the end of the first line, under his feet's middle
      const world = createWorld(lv, WIZ, { x: 290 - WIZ.wizardWidth / 2, y: 0 }); // feet over both lines, their middle over the word
      const watch = createDropWatch();
      let broke = false;
      world.judge = createLandingJudge({
        world,
        physics,
        watch,
        pieces: weak,
        wordDensity: DENSITY,
        onLoose: () => {
          broke = physics.takeEvents().some((e) => e.kind === "loose");
          lv.addHole(1, [{ x: 220, y: 402, w: 80, h: 18 }]);
        },
      });
      for (let i = 0; i < 120 && world.wizard.contact.kind !== "ground"; i++) {
        physics.step();
        step(world, [], FIXED_DT);
        watchDrop(watch, world.wizard);
      }
      expect(broke).toBe(true);
      expect(world.wizard.contact).toMatchObject({ kind: "ground", surface: { kind: "platform", id: 1 } }); // the second line, same height
      expect(world.wizard.y + world.wizard.h).toBe(400);
    });

    it("falling debris never stops his fall: he lands on the line below, not on the word falling with him", () => {
      const s = scene({ spawnX: 480, spawnY: LINE_TOPS[0]! - 400, widths: [90], pieces: weak });
      for (let i = 0; i < 120 && s.loose().length === 0; i++) s.tick();
      expect(s.loose().length).toBeGreaterThan(0);
      for (let i = 0; i < 60 && s.world.wizard.contact.kind !== "ground"; i++) s.tick();
      expect(s.world.wizard.contact).toMatchObject({ kind: "ground", surface: { kind: "platform" } });
      expect(s.world.wizard.y + s.world.wizard.h).toBeGreaterThan(LINE_TOPS[0]!);
      checkLaws(s);
    });

    it("a jump made right after the break is never pulled back, and the break neither spends nor refills an air jump", () => {
      const s = scene({ spawnX: 480, spawnY: LINE_TOPS[0]! - 400, widths: [90], pieces: weak });
      s.world.wizard.airJumpsLeft = 1;
      for (let i = 0; i < 120 && s.loose().length === 0; i++) s.tick();
      expect(s.loose().length).toBeGreaterThan(0);
      expect(s.world.wizard.airJumpsLeft).toBe(1);
      s.tick([{ t: "jump", down: true }]);
      expect(s.world.wizard.vy).toBeLessThan(0);
      const y = s.world.wizard.y;
      s.tick([{ t: "jump", down: false }]);
      s.tick();
      expect(s.world.wizard.y).toBeLessThan(y); // still going up
      expect(s.world.wizard.airJumpsLeft).toBe(0);
    });
  });

  it("the drop watch forgets a fall across a teleport (placed, respawned, a reflow) and on reset", () => {
    const s = scene();
    const w = s.world.wizard;
    const watch = createDropWatch();
    Object.assign(w, { contact: { kind: "air" }, y: 100 });
    watchDrop(watch, w);
    w.y = 110;
    watchDrop(watch, w);
    expect(watch.top).toBe(100); // a fall: its top is kept
    w.y = 600; // placed far below, still in the air
    watchDrop(watch, w);
    expect(watch.top).toBe(600); // not a 500 px fall
    w.y = 610;
    watchDrop(watch, w);
    resetDrop(watch);
    expect(watch).toEqual({ top: null, last: null });
  });

  it("a kick breaks the word at the boot, along the kick and up; one kick, one strike", () => {
    const s = scene();
    s.ticks(20);
    s.world.wizard.facing = 1;
    s.tick([{ t: "kick" }]);
    for (let i = 0; i < 12 && s.kicks.length === 0; i++) s.tick();
    expect(s.kicks).toHaveLength(1);
    const k = s.kicks[0]! as PieceHit;
    expect(k.hit).toBe("piece");
    expect(k.loose).not.toBeNull();
    const p = s.physics.prop(k.loose!);
    expect(p.vx).toBeGreaterThan(100); // along the kick
    expect(p.vy).toBeLessThan(0); // and up
    s.ticks(12);
    expect(s.kicks).toHaveLength(1); // one kick, one strike
    expect(s.physics.previewPaths()).toEqual([]); // a p1 break: progressive matter, no preview path
    checkLaws(s);
  });

  it("a kick reaches the word at his shin and the top of the word ahead of his feet, though the boot's point is in the gap between lines", () => {
    // A real page: lines 26 px apart, word boxes 17 px tall, so the boot's point (5 px
    // above the floor) sits in the 9 px gap between the line he stands on and the one above.
    const strikeAt = (wordTop: number) => {
      const lv = level({ width: 1000, height: 1200, platforms: [{ x0: 100, x1: 900, y: 600, blockId: 0, charStart: 0, charEnd: 10, kind: "line" }] });
      const world = createWorld(lv, WIZ, { x: 300, y: 600 - WIZ.wizardHeight });
      const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(1), pieces: PIECES });
      const front = world.wizard.x + world.wizard.w;
      physics.addCompound([{ key: "w", x: front + 8, y: wordTop + 8.5, w: 30, h: 17 }]);
      const melee = createMelee();
      melee.active = { tick: GROUND_KICK.startupTicks, facing: 1, struck: false };
      world.wizard.facing = 1;
      return physics.strike(kickRecord(world.wizard, melee, PIECES)!).hit;
    };
    expect(strikeAt(600 - 9 - 17)).toBe("piece"); // the line above: its bottom 9 px over the floor
    expect(strikeAt(600)).toBe("piece"); // the line he stands on, just ahead of his feet
    expect(strikeAt(600 - 26 - 26)).toBe("none"); // two lines up: out of the boot's reach
  });

  it("a kick reaches a word standing on the solid he stands on; a solid rising above his feet still blocks it", () => {
    // The lab's Hinges room: a word on a painted shelf, Jay on the same shelf. The boot reaches
    // 5 px below his feet, into the shelf: the floor under him is no wall, so it takes nothing.
    const strikeAt = (kerb: number) => {
      const solids = [{ x: 100, y: 600, w: 800, h: 14, blockId: 0 }];
      const front = 300 + WIZ.wizardWidth;
      if (kerb > 0) solids.push({ x: front + 2, y: 600 - kerb, w: 4, h: kerb, blockId: 1 });
      const lv = level({ width: 1000, height: 1200, solids });
      const world = createWorld(lv, WIZ, { x: 300, y: 600 - WIZ.wizardHeight });
      const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: seededRng(1), pieces: PIECES });
      physics.addCompound([{ key: "w", x: front + 8 + 15, y: 600 - 17.5, w: 30, h: 35 }]);
      const melee = createMelee();
      melee.active = { tick: GROUND_KICK.startupTicks, facing: 1, struck: false };
      world.wizard.facing = 1;
      return physics.strike(kickRecord(world.wizard, melee, PIECES)!).hit;
    };
    expect(strikeAt(0)).toBe("piece"); // on the shelf, beside him
    expect(strikeAt(3)).toBe("solid"); // a kerb 3 px tall, ahead of his feet, between him and the word
  });

  it("a thrown prop strikes along its path: fast, it breaks the first word; set down gently, nothing", () => {
    const s = scene();
    const w = s.words.find((x) => x.line === 2 && x.x > 500)!;
    const fast = s.physics.addProp({ kind: "crate", x: w.x - 120, y: w.y, w: 60, h: 16 })!;
    s.physics.throwProp(fast, 1100, 0);
    s.ticks(30);
    const first = s.loose()[0];
    expect(first).toBeDefined();
    // The first word in its path: the leftmost word on line 2 its box reached.
    const path = s.words.filter((x) => x.line === 2 && x.x + x.w / 2 > w.x - 120 - 30).sort((a, b) => a.x - b.x);
    expect(first!.atoms).toContain(path[0]!.key);
    const t = scene();
    const v = t.words.find((x) => x.line === 2 && x.x > 500)!;
    const gentle = t.physics.addProp({ kind: "word", x: v.x, y: v.y - v.h / 2 - 8, w: 30, h: 14 })!;
    t.physics.placeProp(gentle, v.x, v.y - v.h / 2 - 8);
    t.ticks(120);
    expect(t.events).toEqual([]);
  });

  it("a prop dropped from the hand rests on the line, asleep, breaking nothing; a prop in the hand never strikes", () => {
    const s = scene();
    const w = s.words.find((x) => x.line === 0 && x.x > 400)!;
    const dropped = s.physics.addProp({ kind: "word", x: w.x, y: LINE_TOPS[0]! - 100, w: 30, h: 14 })!;
    s.physics.throwProp(dropped, 0, 0);
    s.ticks(240);
    const p = s.physics.prop(dropped);
    expect(s.events).toEqual([]);
    expect(p.mode).toBe("resting");
    expect(p.y + p.h / 2).toBeCloseTo(LINE_TOPS[0]!, 0);
    const held = s.physics.addProp({ kind: "image", x: w.x - 200, y: s.words[10]!.y, w: 60, h: 40 })!;
    for (let i = 0; i < 60; i++) {
      s.physics.carry(held, w.x - 200 + i * 8, s.words[10]!.y);
      s.tick();
    }
    expect(s.events).toEqual([]);
  });

  it("a prop dropped through attached words onto their line makes exactly one hit and breaks nothing (e2e/reactions.spec.ts)", () => {
    // The words sit on the line, above its top, as the page's text does: a falling prop
    // meets their sensors before the line. The swept strike that breaks nothing is the
    // prop's contact with the page, so it is the hit, even after its reaction slows the
    // prop under hitSpeedMin before the solver meets the line.
    for (const drop of [60, 100, 150, 300]) {
      const s = scene({ wordTop: -20 });
      const w = s.words.find((x) => x.line === 1 && x.x > 400)!;
      s.physics.takeHits();
      const dropped = s.physics.addProp({ kind: "link", x: w.x, y: LINE_TOPS[0]! - drop, w: 18, h: 17 })!;
      s.physics.throwProp(dropped, 0, 0);
      const hits: ReturnType<typeof s.physics.takeHits> = [];
      for (let i = 0; i < 240; i++) {
        s.tick();
        hits.push(...s.physics.takeHits().filter((h) => h.prop === dropped));
      }
      expect(s.events, `a drop of ${drop} px breaks nothing`).toEqual([]);
      expect(hits, `a drop of ${drop} px`).toHaveLength(1);
      expect(hits[0]).toMatchObject({ prop: dropped, on: "platform", blockId: 0 });
      expect(hits[0]!.speed).toBeGreaterThanOrEqual(PROPS.hitSpeedMin);
      expect(s.physics.prop(dropped).mode).toBe("resting");
    }
  });

  it("a grab takes its word out of its compound (L1): the words beside it stay attached, a second claim finds nothing", () => {
    const s = scene();
    const w = s.words.find((x) => x.line === 3 && x.x > 400)!;
    expect(s.physics.takeAtom(w.key)).toBe(true);
    expect(s.physics.takeAtom(w.key)).toBe(false);
    const { attached } = s.physics.compounds();
    const all = attached.flatMap((id) => s.physics.atoms(id));
    expect(all.some((a) => a.key === w.key)).toBe(false);
    expect(all).toHaveLength(s.words.length - 1);
    expect(s.physics.takeEvents()).toEqual([]); // its neighbours keep their attachments
  });

  it("the seeded run: random strikes, L1 and L3 hold every step, and the run is deterministic", () => {
    const run = (seed: number) => {
      const rng = seededRng(seed);
      const s = scene();
      const trace: string[] = [];
      for (let i = 0; i < 240; i++) {
        if (rng() < 0.25) {
          const w = s.words[Math.floor(rng() * s.words.length)]!;
          const angle = rng() * Math.PI * 2;
          const from = { x: w.x - Math.cos(angle) * 40, y: w.y - Math.sin(angle) * 40 };
          const to = { x: w.x + (rng() - 0.5) * w.w, y: w.y + (rng() - 0.5) * w.h };
          const r = s.physics.strike(blow(from, to, 300 + rng() * 1500, 1 + rng() * 8));
          trace.push(`${i}:${r.hit}`);
          s.settle();
        }
        s.tick();
        checkLaws(s);
      }
      return { trace: trace.join(","), events: JSON.stringify(s.events), loose: s.loose().length, props: JSON.stringify(s.physics.props()) };
    };
    const a = run(7);
    expect(a.loose).toBeGreaterThan(3); // things broke
    expect(run(7)).toEqual(a);
  }, 60_000); // about 1 s alone; a loaded CI runner took 16 s

  it("maxPieces is the budget for attached words", () => {
    const s = scene({ pieces: { ...PIECES, maxPieces: 5 } });
    expect(s.lines.every((id) => id === null)).toBe(true); // no line fits
    expect(s.physics.addCompound([{ key: "x", x: 10, y: 10, w: 10, h: 10 }])).not.toBeNull();
    expect(s.physics.pieceCount().atoms).toBe(1);
  });
});
