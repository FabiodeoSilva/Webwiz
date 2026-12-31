// A fixed-tick command tape drives real sim components, without DOM, clocks or a mock physics engine.
// Fixture geometry/tuning comes from the proven P1 kick scene, independently of live balance changes.
import { describe, expect, it } from "vitest";
import { seededRng, type Command } from "@webwiz/protocol";
import type { JayMatter, PiecePhysics, PropPhysics } from "@webwiz/content";
import { FIXED_DT, createWorld, createPhysics, createSwarm, createMelee, createDropWatch,
  createLandingJudge, fixedSteps, jayBodyOf, kickRecord, loadOf, watchDrop, meleePoint, MELEE_TOTAL_TICKS, step, stepCombat, type NewAtom, type PieceEvent, type StrikeResult } from "../src/index.js";
import { TUNING, level } from "./support/movement.js";
import { assertReplay, firstDivergence, snapshot, type Frame } from "./support/replay-trace.js";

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
const MATTER: JayMatter = { jayMassKg: 70, pushMassKg: 32, strainFactor: 3, supportSpeed: 30, hitImpulse: 200, pushGraceSteps: 6, carryRunFloor: 0.6, carryJumpFloor: 0.75 };
// The wizard as the game has him: 54 px wide, one air jump.
const WIZ = { ...TUNING, wizardWidth: 54, airJumps: 1 };

/** A paragraph: seven lines 22 px apart, words 18 px tall, widths in a fixed cycle, 6 px apart, from x 100 to 900. */
const LINE_TOPS = [400, 422, 444, 466, 488, 510, 532];
const WIDTHS = [28, 44, 36, 60, 22, 50, 40];
type Word = NewAtom & { line: number };
const paragraph = (widths = WIDTHS): Word[] => {
  const out: Word[] = [];
  LINE_TOPS.forEach((top, line) => {
    let x = 100;
    for (let i = 0; x < 900; i++) {
      const w = widths[(i + line) % widths.length]!;
      out.push({ key: `${line}:${i}`, line, x: x + w / 2, y: top + 2 + 9, w, h: 18 });
      x += w + 6;
    }
  });
  return out;
};
const FLOOR = LINE_TOPS[4]!; // he stands on the fifth line


const N = 240;
const tape = (omitKick = false): Command[][] => Array.from({ length: N }, (_, tick): Command[] => {
  switch (tick) {
    case 20: return omitKick ? [] : [{ t: "kick" }];
    case 40: return [{ t: "move", x: 1 }, { t: "sprint", down: true }];
    case 55: return [{ t: "jump", down: true }];
    case 66: return [{ t: "jump", down: false }];
    case 75: return [{ t: "jump", down: true }];
    case 84: return [{ t: "jump", down: false }];
    case 96: return [{ t: "move", x: -1 }, { t: "sprint", down: false }];
    case 125: return [{ t: "move", x: 0 }];
    case 150: return [{ t: "crouch", down: true }];
    case 155: return [{ t: "crouch", down: false }];
    case 180: return [{ t: "kick" }];
    default: return [];
  }
});

const run = (seed: number, cadence: readonly number[], input = tape()) => {
  const words = paragraph();
  const lv = level({ width: 1000, height: 1200, platforms: LINE_TOPS.map((y, i) => ({ x0: 100, x1: 900, y, blockId: i, charStart: 0, charEnd: 10, kind: "line" })) });
  // Delay the first spawn until after the guaranteed P1 kick; then exercise actual seeded spawning.
  const world = createWorld(lv, { ...WIZ, bugSpawnEvery: 0.75, spiderSpawnEvery: 1.3 }, { x: 300, y: FLOOR - WIZ.wizardHeight });
  const random = { physics: 0, combat: 0 };
  const pRng = seededRng(seed), cRng = seededRng(seed ^ 0x52A1);
  const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: WIZ.gravity, rng: () => { random.physics++; return pRng(); }, pieces: PIECES, jay: MATTER, maxSlopeDeg: WIZ.maxSlopeDeg });
  world.matter = MATTER;
  for (let line = 0; line < LINE_TOPS.length; line++) physics.addCompound(words.filter(w => w.line === line));
  const byKey = new Map(words.map(w => [w.key, w]));
  const holes: { key: string; id: number }[] = [];
  const events: PieceEvent[] = [];
  const strikes: StrikeResult[] = [];
  const watch = createDropWatch(), melee = createMelee(), swarm = createSwarm(world.tuning);
  const settle = () => {
    for (const event of physics.takeEvents()) {
      events.push(event);
      if (event.kind !== "loose") continue;
      for (const key of event.atoms) {
        const w = byKey.get(key)!;
        const id = holes.length + 1;
        lv.addHole(id, [{ x: w.x - w.w / 2, y: w.y - w.h / 2, w: w.w, h: w.h }]);
        holes.push({ key, id });
      }
    }
  };
  const strike = (r: Parameters<typeof physics.strike>[0]) => {
    const result = physics.strike(r);
    strikes.push(result);
    return result;
  };
  world.judge = createLandingJudge({ world, physics: { strike }, watch, pieces: PIECES, wordDensity: DENSITY, onLoose: settle });

  // A pre-recorded, confirmed prop launch, isolated from the initial kick's geometry.
  const id = physics.addProp({ kind: "word", x: 950, y: 200, w: 32, h: 18 });
  if (id === null) throw new Error("replay fixture could not allocate prop");
  physics.throwProp(id, -30, -80);

  const trace: Frame[] = [];
  let loose = 0, spawned = 0, landed = 0, accumulator = 0, frame = 0;
  const tick = (commands: Command[]) => {
    events.length = strikes.length = 0;
    const before = { ...world.wizard };
    physics.setJay(jayBodyOf(world.wizard)); // ADR-029: his body, his weight, then the report
    physics.bear(loadOf(world, MATTER.jayMassKg));
    physics.step();
    settle();
    world.surfaces = physics.surfaces();
    world.contacts = physics.jayContacts();
    const movement = step(world, commands, FIXED_DT);
    watchDrop(watch, world.wizard);
    const hitters = physics.props().filter(p => p.mode === "flying").map(p => ({ x: p.x - p.w / 2, y: p.y - p.h / 2, w: p.w, h: p.h, speed: Math.hypot(p.vx, p.vy) }));
    const combat = stepCombat(world, swarm, melee, commands, before, { x: 0, y: 0, w: lv.width, h: lv.height }, () => { random.combat++; return cRng(); }, FIXED_DT, hitters, true);
    const kick = kickRecord(world.wizard, melee, PIECES);
    if (kick) strike(kick);
    settle();
    loose += events.filter(e => e.kind === "loose").length;
    spawned += combat.events.filter(e => e.t === "bugSpawned").length;
    landed += movement.filter(e => e.t === "landed").length;
    const bodies = physics.compounds();
    trace.push({ tick: trace.length, commands: snapshot(commands), state: snapshot({
      wizard: world.wizard, held: world.held, surfaces: world.surfaces, swarm, melee, watch, random,
      physics: { props: physics.props(), bodies, atoms: [...bodies.attached, ...bodies.loose].map(id => ({ id, atoms: physics.atoms(id) })), statics: physics.statics(), counts: physics.pieceCount() },
      geometry: { holes, version: lv.holesVersion(), spans: lv.platforms.map(p => ({ id: p.id, spans: lv.piecesOf(p) })) },
      events: { movement, combat, pieces: events, strikes, hits: physics.takeHits() },
    }) });
  };
  // Feed the actual frame accumulator, indexed by simulation tick, not render frame.
  while (trace.length < input.length) {
    if (frame > input.length * 8) throw new Error("cadence produced no progress");
    const plan = fixedSteps(accumulator, FIXED_DT * cadence[frame++ % cadence.length]!);
    accumulator = plan.accumulator;
    for (let i = 0; i < plan.steps; i++) {
      const commands = input[trace.length];
      if (!commands) throw new Error("cadence overshot tape");
      tick(commands);
    }
  }
  return { trace, loose, spawned, landed, holes: holes.length, random };
};

describe("fixed-step simulation replay", () => {
  it("matches every observable tick across 60 Hz, 120 Hz and bursty no-drop frames", () => {
    // 240 is divisible by the burst pattern's total of 4 fixed steps.
    const baseline = run(17, [1]);
    expect(baseline.trace).toHaveLength(N);
    expect(baseline.loose).toBeGreaterThan(0);
    expect(baseline.holes).toBeGreaterThan(0);
    expect(baseline.spawned).toBeGreaterThan(0);
    expect(baseline.landed).toBeGreaterThan(0);
    expect(baseline.random.physics).toBeGreaterThan(0);
    expect(baseline.random.combat).toBeGreaterThan(0);
    assertReplay(baseline.trace, run(17, [0.5]).trace, "seed 17 / 120 Hz");
    assertReplay(baseline.trace, run(17, [3, 0.5, 0.5]).trace, "seed 17 / bursty frames");
  }, 30000);
  it("captures the confirmed melee impact and defeat of a moving foe, not only spawns", () => {
    // Same moving-target geometry as the M3 melee regression, but compare full tick snapshots.
    const fight = () => {
      const world = createWorld(level({ width: 2000, height: 1000, platforms: [{ x0: 0, x1: 2000, y: 600, blockId: 0, charStart: 0, charEnd: 10, kind: "line" }] }),
        { ...TUNING, wizardWidth: 54, runSpeed: 290, sprintSpeed: 420 }, { x: 900, y: 600 - TUNING.wizardHeight });
      const swarm = createSwarm(world.tuning), melee = createMelee(), rng = seededRng(17);
      swarm.spawnIn = swarm.spiderSpawnIn = 999;
      const trace: Frame[] = [];
      let impacts = 0, defeats = 0;
      for (let tick = 0; tick < 41 + MELEE_TOTAL_TICKS; tick++) {
        const commands: Command[] = tick === 0 ? [{ t: "move", x: 1 }, { t: "sprint", down: true }] : tick === 41 ? [{ t: "kick" }] : [];
        if (tick === 41) {
          const p = meleePoint(world.wizard, 1);
          const future = p.x + (Math.abs(world.wizard.vx) + world.tuning.bugChaseSpeed) * 4 * FIXED_DT + 7;
          swarm.bugs.push({ id: 100, x: future - 7, y: p.y - 4, w: 14, h: 8, dir: -1, platform: 0, vy: 0, falling: false });
        }
        const before = { ...world.wizard };
        const movement = step(world, commands, FIXED_DT);
        const combat = stepCombat(world, swarm, melee, commands, before, { x: 0, y: 0, w: 2000, h: 1000 }, rng, FIXED_DT, [], true);
        if (combat.impact) impacts++;
        defeats += combat.events.filter(e => e.t === "bugGone" && e.how === "squashed").length;
        trace.push({ tick, commands: snapshot(commands), state: snapshot({ wizard: world.wizard, held: world.held, swarm, melee, movement, combat }) });
      }
      expect(impacts).toBe(1);
      expect(defeats).toBe(1);
      expect(swarm.hearts).toBe(world.tuning.hearts);
      return trace;
    };
    assertReplay(fight(), fight(), "moving melee target");
  });
  it("detects a removed command at its tick and a changed seed in simulation state", () => {
    const original = run(17, [1]).trace;
    expect(firstDivergence(original, run(17, [1], tape(true)).trace)).toMatchObject({ tick: 20, path: "$.commands.length" });
    const changed = firstDivergence(original, run(18, [1]).trace);
    expect(changed).not.toBeNull();
    expect(changed?.path).toMatch(/^\$\.state\./);
  }, 30000);
});
