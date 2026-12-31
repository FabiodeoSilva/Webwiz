// ADR-032 (two states, one body; the spike): the impacts behaviour tests, from real contacts.
// Out of control (an outside push, or a fall past looseDropPx), Jay is a dynamic body in the
// engine; what he meets, he strikes by L4–L6 as a flying prop does, in every direction. No
// judges here: in control, his own moves break nothing.
import { describe, expect, it } from "vitest";
import { seededRng, type Command } from "@webwiz/protocol";
import {
  FIXED_DT,
  advanceMelee,
  createDropWatch,
  createJayState,
  createMelee,
  createPhysics,
  createWorld,
  stepJay,
  watchDrop,
  type FractureGate,
  type JayState,
  type NewAtom,
  type PieceEvent,
  type PlatformInput,
  type StrikeRecord,
} from "../src/index.js";
import { level } from "./support/movement.js";

const { DEFAULT_JAY_BODY, DEFAULT_JAY_MATTER, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING, LETTER_PIECE_PHYSICS } = await import("@webwiz/content");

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
  // No judges: out of control, what he breaks, his body breaks by its real contacts (ADR-032).
  const state = { current: createJayState() };
  const states: JayState["mode"][] = [];
  const records: StrikeRecord[] = [];
  let landed = 0;
  const tick = (commands: Command[] = []) => {
    physics.step(gate);
    settle();
    world.surfaces = physics.surfaces();
    const before = { x: world.wizard.x, y: world.wizard.y, w: world.wizard.w, h: world.wizard.h };
    const ev = stepJay({ world, physics, state, matter: DEFAULT_JAY_MATTER, body: DEFAULT_JAY_BODY, watch }, commands, FIXED_DT);
    if (ev.some((e) => e.t === "landed")) landed++;
    if (state.current.mode === "control") advanceMelee(world, melee, commands, true, before, [], new Map());
    watchDrop(watch, world.wizard);
    states.push(state.current.mode);
  };
  /** Until he stands or hangs, then a second more for what fell. */
  const run = (max = 600) => {
    let t = 0;
    for (; t < max && (world.wizard.contact.kind === "air" || state.current.mode !== "control"); t++) tick();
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
  return { world, physics, lv, events, loose, tick, run, lineUnder, letterCuts, landed: () => landed, byKey, records, state, states };
};

/** Which lines lost words under x0–x1 (px): how far down he went through. */
const linesBroken = (s: ReturnType<typeof scene>, x0: number, x1: number) =>
  new Set(s.loose().filter((k) => { const a = s.byKey.get(k)!; return a.x + a.w / 2 > x0 && a.x - a.w / 2 < x1; }).map((k) => s.byKey.get(k)!.line)).size;
/**
 * Mirrored (ADR-032 spike): Planck is not mirror-exact. Through the impact (IMPACT_STEPS) the
 * lines he reaches and the count match; once he tumbles through his own debris the words drift
 * apart (seen at 2,000 px/s over 90 steps: 14 and 12 words).
 */
const IMPACT_STEPS = 20;
const linesOf = (s: ReturnType<typeof scene>) => [...new Set(s.loose().map((k) => s.byKey.get(k)!.line))].sort();
/** Which words came off, as (line, column) by x: for mirror comparisons. */
const brokenAt = (s: ReturnType<typeof scene>, mirror: boolean) =>
  s.loose().map((k) => { const a = s.byKey.get(k)!; return `${a.line}@${Math.round(mirror ? W - a.x : a.x)}`; }).sort();

const LADDER = [200, 400, 1000, 2000] as const;
const dropLadder = (w: number, mirror = false) =>
  LADDER.map((drop) => {
    const s = scene({ words: () => [{ w, gap: 6 }], spawnX: 480, drop, mirror });
    s.run();
    return linesBroken(s, mirror ? W - 540 : 480, mirror ? W - 480 : 540);
  });

describe("ADR-032: out of control, Jay is a body, and real contacts break what he meets", () => {
  it("drop ladder: the lines he goes through rise with the drop; 200 px breaks nothing, 2,000 px at least 2", () => {
    for (const w of [30, 90]) {
      const r = dropLadder(w);
      expect(r[0], `${w}: ${r}`).toBe(0);
      for (let i = 1; i < r.length; i++) expect(r[i]!, `${w}: ${r}`).toBeGreaterThanOrEqual(r[i - 1]!);
      expect(r[3]!, `${w}: ${r}`).toBeGreaterThanOrEqual(2);
    }
  });
  it("drop ladder, mirrored: the same", () => {
    expect(dropLadder(30, true)).toEqual(dropLadder(30));
  });
  it("a fall under looseDropPx stays in control; past it, he is a body until he rests, then gets up and is in control", () => {
    const low = scene({ spawnX: 480, drop: 200 });
    low.run();
    expect(low.states).not.toContain("loose");
    const high = scene({ spawnX: 480, drop: 1000 });
    high.run();
    expect(high.states).toContain("loose");
    expect(high.states).toContain("getup");
    expect(high.state.current.mode).toBe("control");
    const x = high.world.wizard.x;
    for (let i = 0; i < 30; i++) high.tick(i === 0 ? [{ t: "move", x: 1 }] : []);
    expect(high.world.wizard.x).toBeGreaterThan(x); // his controller has him again
  });

  // Columns of lone words (30 px, 30 px apart) from x 500; he stands on a floor beside them at line 4.
  const column = (o: Partial<Spec> = {}) => scene({ words: () => [{ w: 30, gap: 30 }], x0: 500, x1: 900, spawnX: 440, drop: TOP - lineTop(4), floorAt: 4, ...o });
  const thrown = (vx: number, vy = 0, mirror = false, steps = 90) => {
    const s = column({ mirror });
    for (let i = 0; i < 5; i++) s.tick();
    s.world.wizard.vx = mirror ? -vx : vx; // an outside push: a knockback, a launch, a blast
    s.world.wizard.vy = vy;
    for (let i = 0; i < steps; i++) s.tick();
    return s;
  };
  it("side ladder: thrown at 600, 1,200 and 2,000 px/s into words, the breaks rise with speed; 600 stays in control and breaks nothing", () => {
    const r = [600, 1200, 2000].map((v) => thrown(v));
    const n = r.map((s) => s.loose().length);
    expect(r[0]!.states, `${n}`).not.toContain("loose");
    expect(n[0], `${n}`).toBe(0);
    expect(n[1]!, `${n}`).toBeGreaterThan(0);
    expect(n[2]!, `${n}`).toBeGreaterThan(n[1]!);
  });
  it("walking into the words breaks nothing", () => {
    const s = column();
    for (let i = 0; i < 120; i++) s.tick([{ t: "move", x: 1 }]);
    expect(s.world.wizard.x).toBeGreaterThan(500);
    expect(s.states).not.toContain("loose");
    expect(s.loose()).toEqual([]);
  });
  it("side, mirrored: 1,200 px/s word for word; 2,000 px/s the same lines and count through the impact", () => {
    expect(brokenAt(thrown(1200, 0, true), true)).toEqual(brokenAt(thrown(1200), false)); // he doesn't tumble: word for word
    const a = thrown(2000, 0, false, IMPACT_STEPS), b = thrown(2000, 0, true, IMPACT_STEPS);
    expect(linesOf(b)).toEqual(linesOf(a));
    expect(b.loose().length).toBe(a.loose().length);
  });

  // He stands on line 5, under lines 0–4.
  const under = () => scene({ words: () => [{ w: 30, gap: 30 }], spawnX: 480, drop: TOP - lineTop(5) });
  it("from below: launched up fast, he breaks the line above; an ordinary jump passes through and breaks nothing", () => {
    const hit = under();
    for (let i = 0; i < 5; i++) hit.tick();
    hit.world.wizard.vy = -2400;
    for (let i = 0; i < 10; i++) hit.tick();
    expect(hit.states).toContain("loose");
    expect(hit.loose().some((k) => hit.byKey.get(k)!.line < 5), `${hit.loose()}`).toBe(true);
    const jump = under();
    for (let i = 0; i < 5; i++) jump.tick();
    jump.tick([{ t: "jump", down: true }]);
    for (let i = 0; i < 20; i++) jump.tick();
    expect(jump.states).not.toContain("loose");
    expect(jump.world.wizard.y + jump.world.wizard.h).toBeLessThan(lineTop(4));
    expect(jump.loose()).toEqual([]);
  });
  it("diagonal: thrown up and sideways at 45°, the first words he meets are those of the column's near side", () => {
    for (const mirror of [false, true]) {
      const s = thrown(1600, -1600, mirror);
      const first = s.events.find((e) => e.kind === "loose");
      expect(first, "something broke").toBeDefined();
      const xs = (first as { atoms: string[] }).atoms.map((k) => s.byKey.get(k)!.x);
      const near = mirror ? W - 515 : 515; // the column's first word's centre
      expect(Math.min(...xs.map((x) => Math.abs(x - near)))).toBeLessThan(1);
    }
  });
  it("diagonal, mirrored: the same words through the impact", () => {
    expect(brokenAt(thrown(1600, -1600, true, IMPACT_STEPS), true)).toEqual(brokenAt(thrown(1600, -1600, false, IMPACT_STEPS), false));
  });
});
