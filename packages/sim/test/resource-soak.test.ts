// Inspection is test-only: Planck otherwise stays behind the wrapper.
import { describe, expect, it, vi } from "vitest";
import { World } from "planck";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, type Level } from "../src/level.js";
import { createPhysics, type Physics } from "../src/physics.js";
import { resourceErrors, type FixtureTag, type SolverBody } from "./support/resource-census.js";

const PROPS: PropPhysics = {
  density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 },
  friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6,
  staticMarginPx: 160, maxStaticBodies: 24, maxDynamicProps: 12, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05,
};
const PIECES: PiecePhysics = {
  maxPieces: 200, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80,
  attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720, neighbourGapEm: 1,
  kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7,
  strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6,
};
const levelOf = (dy = 0) => buildLevel({
  platforms: Array.from({ length: 14 }, (_, i) => ({ x0: 100, x1: 1100, y: 600 + i * 100 + dy, blockId: i, charStart: 0, charEnd: 80, kind: "line" as const })),
  solids: [{ x: 900, y: 850 + dy, w: 90, h: 100, blockId: 20 }],
  width: 1200, height: 2800, contentEmPx: 16,
});

/** Capture the real World during construction without altering its methods or
 * retaining a spy's entire history of allocated and destroyed bodies. */
const scene = (seed = 1) => {
  const level = levelOf();
  const spy = vi.spyOn(World.prototype, "createBody");
  try {
    const physics = createPhysics({ level, physics: PROPS, gravityPx: 2200, rng: seededRng(seed), pieces: PIECES });
    const world = spy.mock.contexts[0] as World | undefined;
    if (!world) throw new Error("the Planck world was not captured");
    return { level, physics, world };
  } finally {
    spy.mockRestore();
  }
};

const audit = (physics: Physics, world: World, level: Level, label: string) => {
  const bodies: SolverBody[] = [];
  for (let body = world.getBodyList(); body; body = body.getNext()) {
    const fixtures: (FixtureTag | null)[] = [];
    for (let f = body.getFixtureList(); f; f = f.getNext()) fixtures.push((f.getUserData() ?? null) as FixtureTag | null);
    bodies.push({ fixtures });
  }
  const { attached, loose } = physics.compounds();
  const looseIds = new Set(loose);
  const expected = {
    statics: physics.statics().alive,
    staticFixtures: new Map<string, number>([
      ...level.platforms.map((p): [string, number] => [`platform:${p.id}`, level.piecesOf(p).length]),
      ...level.solids.map((p): [string, number] => [`solid:${p.id}`, 1]),
    ]),
    props: physics.props().map((p) => ({ id: p.id, fixtures: looseIds.has(p.id) ? physics.atoms(p.id).length : 1 })),
    attached: attached.map((id) => ({ id, atoms: physics.atoms(id).map((a) => a.key) })),
    pockets: physics.pockets(),
  };
  expect(resourceErrors(bodies, expected), label).toEqual([]);
  expect(world.getBodyCount(), label).toBe(bodies.length);
  expect(physics.propCount(), label).toBeLessThanOrEqual(PROPS.maxDynamicProps);
  expect(expected.statics, label).toBeLessThanOrEqual(PROPS.maxStaticBodies);
  expect(world.getJointCount(), label).toBe(0);
};

const empty = (physics: Physics, world: World, level: Level, label: string) => {
  for (const id of physics.compounds().attached) physics.removeCompound(id);
  for (const p of physics.props()) physics.removeProp(p.id);
  // Static cache leases expire on the next physics step, not synchronously with
  // removal. Prove the actual solver returns to its one-wall baseline.
  physics.step();
  expect(physics.compounds()).toEqual({ attached: [], loose: [] });
  expect(physics.props()).toEqual([]);
  expect(physics.statics()).toEqual({ alive: 0, wanted: 0 });
  expect(world.getContactCount(), label).toBe(0);
  expect(world.getContactList(), label).toBeNull();
  expect(world.getBodyCount(), label).toBe(1);
  audit(physics, world, level, label);
  physics.takeHits();
  physics.takeEvents();
};

describe("solver resource lifecycle", () => {
  it("returns to exactly one wall after 64 bursts of throws, fracture, holes and reflow", () => {
    const s = scene(91);
    let level = s.level;
    const { physics, world } = s;
    const rng = seededRng(19);
    let breaks = 0;
    let staticsUsed = 0;
    audit(physics, world, level, "initial wall");

    for (let cycle = 0; cycle < 64; cycle++) {
      const line = level.platforms[(cycle * 3) % level.platforms.length]!;
      const cy = line.y - 80;
      const x = 300 + Math.floor(rng() * 200);
      const id = physics.addCompound([{ key: `word:${cycle}`, x, y: cy, w: 60, h: 18 }])!;
      // A real strike through a word, then either reattach on abort or remove
      // after successful publication. Both paths must destroy/rebuild fixtures.
      const hit = physics.strike({ from: { x: x - 35, y: cy }, to: { x, y: cy }, v: { x: 1400, y: 0 }, mass: 20 });
      expect(hit.hit).toBe("piece");
      expect(physics.compounds().loose, `cycle ${cycle}`).toContain(id);
      breaks++;
      audit(physics, world, level, `cycle ${cycle}: loosen`);
      if (cycle % 2 === 0) {
        expect(physics.reattach(id)).toBe(true);
        audit(physics, world, level, `cycle ${cycle}: reattach`);
        physics.removeCompound(id);
      }

      // Exercise the real dynamic cap and move the static working set to
      // different parts of the document. Never inject a replacement body at cap.
      while (physics.propCount() < PROPS.maxDynamicProps) {
        const n = physics.propCount();
        const p = physics.addProp({ kind: "word", x: 150 + n * 70, y: cy - 50 - (n % 3) * 25, w: 28, h: 16 })!;
        physics.throwProp(p, (n % 2 ? 1 : -1) * 200, 800);
      }
      expect(physics.addProp({ kind: "word", x: 500, y: cy, w: 10, h: 10 })).toBeNull();
      level.addHole(cycle + 1, [{ x: 330, y: line.y - 1, w: 90, h: 2 }]);
      for (let step = 0; step < 24; step++) {
        physics.step();
        if (step % 6 === 0) audit(physics, world, level, `cycle ${cycle}, step ${step}`);
        staticsUsed = Math.max(staticsUsed, physics.statics().alive);
      }
      level.removeHole(cycle + 1);
      physics.step();
      audit(physics, world, level, `cycle ${cycle}: close hole`);

      if (cycle % 3 === 0) {
        // Reflow while bodies are alive, not merely after deleting them.
        level = levelOf(cycle % 11);
        physics.setLevel(level);
        audit(physics, world, level, `cycle ${cycle}: reflow`);
        physics.step();
      }
      empty(physics, world, level, `cycle ${cycle}: no bodies retained`);
    }
    expect(breaks).toBe(64);
    expect(staticsUsed).toBeGreaterThan(0);
  }, 60_000);

  it("does not leak a real body or fixture when a loose compound splits after impact", () => {
    const { physics, world, level } = scene(1);
    const id = physics.addCompound([
      { key: "left", x: 330, y: 300, w: 40, h: 18 },
      { key: "right", x: 370, y: 300, w: 40, h: 18 },
    ])!;
    physics.strike({ from: { x: 314, y: 280 }, to: { x: 314, y: 300 }, v: { x: 0, y: 500 }, mass: 1 });
    physics.strike({ from: { x: 352, y: 280 }, to: { x: 352, y: 300 }, v: { x: 0, y: 500 }, mass: 1 });
    expect(physics.compounds().loose).toEqual([id]);
    physics.throwProp(id, 0, 1400);
    let split = false;
    for (let step = 0; step < 120 && !split; step++) {
      physics.step();
      audit(physics, world, level, `split step ${step}`);
      split = physics.takeEvents().some((e) => e.kind === "split");
    }
    expect(split).toBe(true);
    expect(physics.compounds().loose).toHaveLength(2);
    empty(physics, world, level, "split cleanup");
  });
});
