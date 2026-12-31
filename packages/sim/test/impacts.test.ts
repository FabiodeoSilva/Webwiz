// Impacts (docs/proposals/impacts.md, rules 1–5; physics.md L6 as amended 2026-12-31): anything
// that moves fast hits what it meets. One law: the face of his body that meets text first (feet,
// side, head) strikes it along its normal at his speed toward it, before his motion cap (a fall's
// from its drop, capped at strikeDropMaxPx); every word on that face takes a share by contact width;
// what's left after a break goes on along his motion. Below strikeSpeedMin nothing is judged: lines
// stay one-way. Ledge catches are judged from his hands; falling props by the same rule.
import { describe, expect, it } from "vitest";
import { seededRng, type Command } from "@webwiz/protocol";
import {
  FIXED_DT,
  advanceMelee,
  createDropWatch,
  createImpactJudge,
  createLandingJudge,
  createMelee,
  createPhysics,
  createWorld,
  step,
  watchDrop,
  type FractureGate,
  type NewAtom,
  type PieceEvent,
  type PlatformInput,
  type StrikeRecord,
} from "../src/index.js";
import { level } from "./support/movement.js";

// The shipped values, as the game passes them in (sim imports content for types only, so at run time).
const { DEFAULT_JAY_MATTER, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING, LETTER_PIECE_PHYSICS } = await import("@webwiz/content");

const W = 1000;
const LINE_GAP = 22;
const TOP = 400;
const LINES = 7;
const lineTop = (i: number) => TOP + i * LINE_GAP;

type Spec = {
  /** Each line's words, left to right: width and the gap after it (6 px, under an em, bonds them). */
  words?: (line: number) => { w: number; gap: number }[];
  /** Where each line starts and ends (a line's end is a ledge). */
  x0?: number;
  x1?: number;
  /** Letters as atoms, `letterPx` wide, grouped by word (L3), as the game builds them. */
  letterPx?: number;
  spawnX: number;
  /** His feet this far above the top line. */
  drop: number;
  mirror?: boolean;
  pieces?: Partial<typeof LETTER_PIECE_PHYSICS>;
  gate?: FractureGate;
  /** A solid floor at this line's top, left of the lines (x 0 to x0): somewhere to stand beside them. */
  floorAt?: number;
};

const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };

const scene = (s: Spec) => {
  const X = (x: number) => (s.mirror ? W - x : x);
  const x0 = s.x0 ?? 100;
  const x1 = s.x1 ?? 900;
  const atoms: (NewAtom & { line: number; word: string })[] = [];
  for (let line = 0; line < LINES; line++) {
    let x = x0;
    const words = s.words?.(line) ?? [{ w: 40, gap: 6 }];
    for (let i = 0; x < x1; i++) {
      const { w, gap } = words[i % words.length]!;
      const ww = Math.min(w, x1 - x);
      const word = `${line}:${i}`;
      const n = s.letterPx ? Math.max(1, Math.round(ww / s.letterPx)) : 1;
      for (let k = 0; k < n; k++) {
        const lw = ww / n;
        const cx = x + lw * (k + 0.5);
        atoms.push({ key: n > 1 ? `${word}.${k}` : word, line, word, x: X(cx), y: lineTop(line) + 2 + 9, w: lw, h: 18, ...(n > 1 ? { group: word } : {}) });
      }
      x += ww + gap;
    }
  }
  const platforms: PlatformInput[] = Array.from({ length: LINES }, (_, i) => ({ x0: Math.min(X(x0), X(x1)), x1: Math.max(X(x0), X(x1)), y: lineTop(i), blockId: i, charStart: 0, charEnd: 10, kind: "line" }));
  const solids = s.floorAt === undefined ? [] : [{ x: s.mirror ? W - x0 : 0, y: lineTop(s.floorAt), w: x0, h: 40, blockId: 99 }];
  const lv = level({ width: W, height: 1400, platforms, solids });
  const tuning = DEFAULT_TUNING;
  const world = createWorld(lv, tuning, { x: X(s.spawnX) - (s.mirror ? tuning.wizardWidth : 0), y: TOP - s.drop - tuning.wizardHeight });
  const pieces = { ...LETTER_PIECE_PHYSICS, ...s.pieces };
  const physics = createPhysics({ level: lv, physics: DEFAULT_PROP_PHYSICS, gravityPx: tuning.gravity, rng: seededRng(1), pieces });
  const gate = s.gate ?? open;
  // One compound per run, as the game's zone builds them: words under an em (18 px) apart are bonded.
  for (let line = 0; line < LINES; line++) {
    let run: NewAtom[] = [];
    for (const a of atoms.filter((q) => q.line === line).sort((p, q) => p.x - q.x)) {
      const last = run[run.length - 1];
      if (last && Math.abs(a.x - last.x) - (a.w + last.w) / 2 >= 18) { physics.addCompound(run); run = []; }
      run.push(a);
    }
    if (run.length) physics.addCompound(run);
  }
  const byKey = new Map(atoms.map((a) => [a.key, a]));
  const events: PieceEvent[] = [];
  let hole = 1;
  /** As the game does (L2): what came off the page leaves a hole in the level the same step. */
  const settle = () => {
    for (const e of physics.takeEvents()) {
      events.push(e);
      if (e.kind !== "loose") continue;
      // One hole per run, spaces included, as the game opens a run's text range.
      const run = e.atoms.map((key) => byKey.get(key)!);
      const x0 = Math.min(...run.map((a) => a.x - a.w / 2));
      const x1 = Math.max(...run.map((a) => a.x + a.w / 2));
      lv.addHole(hole++, [{ x: x0, y: run[0]!.y - 9, w: x1 - x0, h: 18 }]);
    }
  };
  world.matter = DEFAULT_JAY_MATTER;
  const melee = createMelee();
  const watch = createDropWatch();
  const records: StrikeRecord[] = [];
  const strike = (r: StrikeRecord) => { records.push(r); return physics.strike(r, gate); };
  world.judge = createLandingJudge({ world, physics: { strike }, watch, pieces, wordDensity: DEFAULT_PROP_PHYSICS.density.word, onLoose: settle });
  world.impact = createImpactJudge({ world, physics: { strike }, pieces, wordDensity: DEFAULT_PROP_PHYSICS.density.word, onLoose: settle });
  let landed = 0;
  const tick = (commands: Command[] = []) => {
    physics.step(gate);
    settle();
    world.surfaces = physics.surfaces();
    const before = { x: world.wizard.x, y: world.wizard.y, w: world.wizard.w, h: world.wizard.h };
    if (step(world, commands, FIXED_DT).some((e) => e.t === "landed")) landed++;
    advanceMelee(world, melee, commands, true, before, [], new Map());
    watchDrop(watch, world.wizard);
  };
  /** Until he stands or hangs, then a second more for what fell. */
  const run = (max = 600) => {
    let t = 0;
    for (; t < max && world.wizard.contact.kind === "air"; t++) tick();
    for (let i = 0; i < 60; i++) tick();
    return t;
  };
  const loose = () => events.flatMap((e) => (e.kind === "loose" ? e.atoms : []));
  /** The lines whose words under his landing came off: which line his feet stand on (0 = the top line held). */
  const lineUnder = () => {
    const feet = world.wizard.y + world.wizard.h;
    const i = Array.from({ length: LINES }, (_, k) => lineTop(k)).findIndex((y) => Math.abs(y - feet) < 1);
    return i < 0 ? LINES : i;
  };
  const letterCuts = () => events.filter((e) => e.kind === "cut" && byKey.get(e.a)?.word !== undefined && byKey.get(e.a)!.word === byKey.get(e.b)?.word).length;
  return { world, physics, lv, events, loose, tick, run, lineUnder, letterCuts, landed: () => landed, byKey, records };
};

const LADDER = [200, 400, 1000, 2000] as const;
const ladder = (w: number, o: Partial<Spec> = {}) =>
  LADDER.map((drop) => {
    const s = scene({ words: () => [{ w, gap: 6 }], spawnX: 480, drop, ...o });
    s.run();
    return s.lineUnder();
  });

describe("impacts: anything that moves fast hits what it meets", () => {
  it("the shipped values: the drop cap is 4,000 px", () => {
    expect(LETTER_PIECE_PHYSICS.strikeDropMaxPx).toBe(4000);
  });

  for (const w of [30, 90]) {
    it(`drop ladder on ${w} px words: the lines broken through rise with the drop; 200 px breaks nothing, 2,000 px goes through at least 2`, () => {
      const lines = ladder(w);
      for (let i = 1; i < lines.length; i++) expect(lines[i], JSON.stringify(lines)).toBeGreaterThanOrEqual(lines[i - 1]!);
      expect(lines[0], JSON.stringify(lines)).toBe(0);
      expect(lines[3], JSON.stringify(lines)).toBeGreaterThanOrEqual(2);
    });
  }

  it("mirrored, the ladder is the same", () => {
    for (const w of [30, 90]) expect(ladder(w, { mirror: true })).toEqual(ladder(w));
  });

  it("the drop is capped: a fall of 8,000 px hits as a fall of 4,000 px", () => {
    const at = (drop: number) => {
      const s = scene({ words: () => [{ w: 90, gap: 6 }], spawnX: 480, drop, pieces: { strikeDropMaxPx: 1000 } });
      s.run(1200);
      return [s.lineUnder(), s.loose().length];
    };
    expect(at(3000)).toEqual(at(1000));
  });

  it("the whole footprint: a lone word under the edge of his feet breaks where the same word between neighbours holds", () => {
    // His feet span 54 px from x 478; a 30 px word at 510–540 lies under their right edge, not their middle (505).
    const lone = (line: number) => (line === 0 ? [{ w: 30, gap: 400 }] : [{ w: 40, gap: 6 }]);
    const bonded = (line: number) => (line === 0 ? [{ w: 30, gap: 6 }] : [{ w: 40, gap: 6 }]);
    const at = (words: Spec["words"]) => {
      const s = scene({ words, x0: 510, spawnX: 478, drop: 200 });
      s.run();
      return { line: s.lineUnder(), loose: s.loose() };
    };
    const a = at(lone);
    const b = at(bonded);
    expect(a.loose).toContain("0:0");
    expect(a.line).toBeGreaterThanOrEqual(1);
    expect(b.loose).not.toContain("0:0");
    expect(b.line).toBe(0);
  });

  it("letters: at the top of the ladder, a letter comes off a word", () => {
    // Narrow lines (letters are many atoms): room for them all.
    const s = scene({ words: () => [{ w: 48, gap: 6 }], letterPx: 8, x0: 360, x1: 640, spawnX: 480, drop: 2000, pieces: { maxPieces: 1000 } });
    s.run();
    expect(s.lineUnder()).toBeGreaterThanOrEqual(1);
    expect(s.letterCuts()).toBeGreaterThan(0);
  });

  it("a landing is atomic: with room for one body, a footprint that would free two breaks nothing", () => {
    // Two lone words under his feet (24 px apart, over an em: unbonded), each its own run: freeing both needs two bodies.
    const words = (line: number) => (line === 0 ? [{ w: 16, gap: 24 }] : [{ w: 40, gap: 6 }]);
    const s = scene({ words, x0: 480, spawnX: 476, drop: 2000, gate: { admissible: { has: () => true }, budget: { bodies: 1, atoms: Infinity } } });
    for (let i = 0; i < 200 && s.world.wizard.contact.kind === "air"; i++) s.tick();
    expect(s.loose()).toEqual([]);
    expect(s.lineUnder()).toBe(0);
  });

  it("guards: a full jump onto a line breaks nothing", () => {
    const s = scene({ words: () => [{ w: 30, gap: 6 }], spawnX: 480, drop: 0 });
    s.run();
    expect(s.lineUnder()).toBe(0);
    s.tick([{ t: "jump", down: true }]);
    for (let i = 0; i < 6; i++) s.tick();
    s.tick([{ t: "jump", down: false }]);
    s.run();
    expect(s.lineUnder()).toBe(0);
    expect(s.loose()).toEqual([]);
  });

  describe("ledge catches, from his hands", () => {
    // Lines end at x 500: each end is a ledge. He falls just past it, his hands at its height.
    const ledge = (drop: number, mirror = false) => {
      const s = scene({ words: () => [{ w: 40, gap: 6 }], x0: 100, x1: 500, spawnX: 502, drop, mirror });
      s.run();
      return { contact: s.world.wizard.contact.kind, y: s.world.wizard.y, loose: s.loose(), s };
    };
    it("a gentle catch holds the top ledge", () => {
      const r = ledge(60);
      expect(r.contact).toBe("ledge");
      expect(r.loose).toEqual([]);
      expect(r.y).toBeCloseTo(lineTop(0), 0);
    });
    it("a hard one tears the ledge's word loose, and he catches a ledge further down", () => {
      const r = ledge(2000);
      expect(r.loose.length).toBeGreaterThan(0);
      expect(r.contact).toBe("ledge");
      expect(r.y).toBeGreaterThan(lineTop(0) + 1);
    });
    it("mirrored, the same", () => {
      const a = ledge(2000);
      const b = ledge(2000, true);
      expect(b.contact).toBe(a.contact);
      expect(b.y).toBeCloseTo(a.y, 3);
      expect(b.loose.length).toBe(a.loose.length);
    });
  });

  it("falling bodies: a heavy crate dropped from high goes through lines by the same rule", () => {
    const fall = (drop: number) => {
      const s = scene({ words: () => [{ w: 40, gap: 6 }], spawnX: 100, drop: 0 });
      s.run();
      const crate = s.physics.addProp({ kind: "crate", x: 500, y: TOP - drop - 31, w: 60, h: 60 })!;
      s.physics.throwProp(crate, 0, 0);
      for (let i = 0; i < 240; i++) s.tick();
      // The lines it broke through: those with words under it (x 470–530) off the page.
      const off = new Set(s.loose());
      return Array.from({ length: LINES }, (_, k) => k).filter((k) =>
        [...s.byKey.values()].some((a) => a.line === k && off.has(a.key) && a.x + a.w / 2 > 470 && a.x - a.w / 2 < 530)).length;
    };
    expect(fall(0)).toBe(0);
    expect(fall(2000)).toBeGreaterThanOrEqual(2);
  });

  describe("any direction: the face he meets first", () => {
    // Columns of lone words (30 px, 30 px apart: unbonded) from x 500; he stands on a floor beside them at line 4.
    const column = (o: Partial<Spec> = {}) => scene({ words: () => [{ w: 30, gap: 30 }], x0: 500, x1: 900, spawnX: 440, drop: TOP - lineTop(4), floorAt: 4, ...o });
    const thrown = (speed: number, mirror = false) => {
      const s = column({ mirror });
      for (let i = 0; i < 5; i++) s.tick();
      s.world.wizard.vx = mirror ? -speed : speed; // thrown: a knockback or a launch, never his own move
      for (let i = 0; i < 20; i++) s.tick();
      return s;
    };
    it("the shipped strike speed is 1.2 × his fastest own move", () => {
      const t = DEFAULT_TUNING;
      expect(LETTER_PIECE_PHYSICS.strikeSpeedMin).toBeCloseTo(1.2 * Math.max(t.walkSpeed, t.runSpeed, t.sprintSpeed, t.jumpSpeed, t.wallJumpSpeed), 9);
    });
    it("side ladder: thrown into a column of words at 600, 1,200 and 2,000 px/s, the breaks rise with speed; walking in breaks nothing", () => {
      const breaks = [600, 1200, 2000].map((v) => thrown(v).loose().length);
      expect(breaks[0], JSON.stringify(breaks)).toBe(0);
      expect(breaks[1]!, JSON.stringify(breaks)).toBeGreaterThanOrEqual(breaks[0]!);
      expect(breaks[2]!, JSON.stringify(breaks)).toBeGreaterThan(breaks[1]!);
      const walk = column();
      for (let i = 0; i < 120; i++) walk.tick(i === 0 ? [{ t: "move", x: 1 }] : []);
      expect(walk.world.wizard.x).toBeGreaterThan(500); // he walked in among the words
      expect(walk.loose()).toEqual([]);
    });
    // At his 70 kg, any text breaks above strikeSpeedMin; what holds is a strike that can't commit
    // (atomic, the fracture budget spent): solid for that contact.
    const spent: FractureGate = { admissible: { has: () => true }, budget: { bodies: 0, atoms: 0 } };
    it("side: a hit that holds stops him at the words and bounces him back", () => {
      const s = column({ gate: spent });
      for (let i = 0; i < 5; i++) s.tick();
      s.world.wizard.x = 500 - s.world.wizard.w - 6; // 6 px short of the words
      s.world.wizard.vx = 1200;
      s.tick();
      expect(s.loose()).toEqual([]);
      expect(s.world.wizard.x + s.world.wizard.w).toBeLessThanOrEqual(500 + 1e-6);
      expect(s.world.wizard.vx).toBeLessThan(0);
    });
    it("side, mirrored: the same", () => {
      for (const v of [1200, 2000]) expect(thrown(v, true).loose().length).toBe(thrown(v).loose().length);
    });

    // He stands on line 5, under lines 0–4 (his 44 px body spans lines 3 and 4; his head is just under line 2).
    const under = (words: Spec["words"], mirror = false) => scene({ words, spawnX: 480, drop: TOP - lineTop(5), mirror });
    const launch = (s: ReturnType<typeof scene>, vy: number) => {
      for (let i = 0; i < 5; i++) s.tick();
      s.world.wizard.vy = vy;
      s.world.wizard.contact = { kind: "air" };
      s.tick();
    };
    it("from below: a fast upward hit breaks the line above; an ordinary jump passes through it", () => {
      const hit = under(() => [{ w: 30, gap: 30 }]);
      launch(hit, -2400);
      expect(hit.loose().some((k) => k.startsWith("2:"))).toBe(true);
      const jump = under(() => [{ w: 30, gap: 30 }]);
      for (let i = 0; i < 5; i++) jump.tick();
      jump.tick([{ t: "jump", down: true }]);
      for (let i = 0; i < 20; i++) jump.tick();
      expect(jump.world.wizard.y + jump.world.wizard.h).toBeLessThan(lineTop(3)); // up through line 2's level
      expect(jump.loose()).toEqual([]);
    });
    it("from below: a hit that holds stops him under the words and bounces him down", () => {
      const s = scene({ words: () => [{ w: 30, gap: 30 }], spawnX: 480, drop: TOP - lineTop(5), gate: spent });
      launch(s, -2400);
      expect(s.loose()).toEqual([]);
      expect(s.world.wizard.y).toBeGreaterThanOrEqual(lineTop(2) + 20 - 1e-6);
      expect(s.world.wizard.vy).toBeGreaterThan(0);
    });
    it("diagonal: a 45° hit loads the face it meets first, along that face's normal", () => {
      for (const mirror of [false, true]) {
        const s = column({ mirror });
        for (let i = 0; i < 5; i++) s.tick();
        s.records.length = 0;
        s.world.wizard.vx = mirror ? -1600 : 1600;
        s.world.wizard.vy = -1600;
        s.world.wizard.contact = { kind: "air" };
        s.tick();
        const first = s.records[0]!;
        expect(first.face?.axis).toBe("x");
        expect(first.v.y).toBe(0);
        expect(Math.sign(first.v.x)).toBe(mirror ? -1 : 1);
      }
    });
  });
});
