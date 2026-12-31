// Holes (ADR-023, decision 2): a grabbed element's rectangles are cut out of the
// level's surfaces. The wizard's feet are a box: a gap narrower than holeFeetFraction
// of his width is walked over, a wider one drops him. Props fall through holes too.
import type { PropPhysics, Tuning } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { FIXED_DT, buildLevel, createPhysics, createWorld, step, type Command, type LevelInput, type World } from "../src/index.js";

// The tests' own numbers (sim imports content for types only).
const TUNING: Tuning = {
  maxSlopeDeg: 50,
  density: "A",
  wizardWidth: 18,
  wizardHeight: 44,
  walkSpeed: 220,
  runSpeed: 220,
  runRampTime: 0.4,
  groundAccel: 2400,
  airAccel: 1400,
  groundFriction: 2600,
  gravity: 2200,
  fallGravityMultiplier: 1,
  jumpSpeed: 720,
  jumpCut: 0.45,
  maxFallSpeed: 1100,
  coyoteTime: 0.1,
  jumpBuffer: 0.12,
  fallThroughSpeed: 650,
  airJumps: 0,
  holeFeetFraction: 0.6,
  healAfter: 15,
  wallSlideSpeed: 160,
  wallJumpSpeed: 760,
  wallJumpAngle: 60,
  wallJumpLock: 0.12,
  ledgeReach: 10,
  ledgeLetGoLock: 0.25,
  sprintSpeed: 420,
  crouchSpeed: 110,
  crouchHeight: 26,
  slideFriction: 500,
  bugMax: 5,
  bugSpawnEvery: 2,
  bugSpawnRange: 500,
  bugSpeed: 45,
  bugChaseSpeed: 90,
  hearts: 3,
  hurtInvulnerable: 1.2,
  knockbackSpeed: 380,
  squashSpeed: 250,
  spiderMax: 2,
  spiderSpawnEvery: 6,
  spiderSpeed: 40,
  spiderDropSpeed: 160,
  spiderClimbSpeed: 70,
  spiderChaseLines: 2,
  silkCutSpeed: 120,
};
const PHYS: PropPhysics = {
  density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 },
  friction: 0.6,
  restitution: 0,
  throwSpeedMax: 1400,
  throwSpin: 6,
  staticMarginPx: 160,
  maxStaticBodies: 300,
  maxDynamicProps: 30,
  hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05,
};
const line = (x0: number, x1: number, y: number, blockId = 0) => ({ x0, x1, y, blockId, charStart: 0, charEnd: 100, kind: "line" }) as const;
const level = (input: Partial<LevelInput> = {}) => buildLevel({ platforms: [], solids: [], width: 2000, height: 3000, contentEmPx: 14, ...input });
const run = (world: World, seconds: number, commands: Command[] = []) => {
  for (let i = 0; i < Math.round(seconds / FIXED_DT); i++) step(world, i === 0 ? commands : [], FIXED_DT);
};
const feet = (w: World) => w.wizard.y + w.wizard.h;
/** A word's hole on the upper line (glyph tops at y = 500; the rect is the line box around them). */
const wordHole = (x: number, w: number) => [{ x, y: 496, w, h: 22 }];

describe("the level's holes", () => {
  it("cuts a platform into the pieces a hole leaves", () => {
    const l = level({ platforms: [line(0, 400, 500)] });
    const p = l.platforms[0]!;
    expect(l.piecesOf(p)).toEqual([[0, 400]]);
    l.addHole(1, wordHole(100, 40));
    expect(l.piecesOf(p)).toEqual([[0, 100], [140, 400]]);
    l.addHole(2, wordHole(130, 30)); // overlapping holes merge
    expect(l.piecesOf(p)).toEqual([[0, 100], [160, 400]]);
    l.removeHole(1);
    expect(l.piecesOf(p)).toEqual([[0, 130], [160, 400]]);
    l.removeHole(2);
    expect(l.piecesOf(p)).toEqual([[0, 400]]);
  });

  it("cuts only the platforms its rectangle crosses at their height", () => {
    const l = level({ platforms: [line(0, 400, 500), line(0, 400, 540)] });
    l.addHole(1, wordHole(100, 40));
    expect(l.piecesOf(l.platforms[1]!)).toEqual([[0, 400]]);
  });

  it("takes a solid it covers out of the level (a hidden image)", () => {
    const l = level({ solids: [{ x: 100, y: 200, w: 80, h: 60, blockId: 3 }] });
    expect(l.solidsIn(0, 0, 1000, 1000)).toHaveLength(1);
    l.addHole(7, [{ x: 100, y: 200, w: 80, h: 60 }]);
    expect(l.solidsIn(0, 0, 1000, 1000)).toHaveLength(0);
    l.removeHole(7);
    expect(l.solidsIn(0, 0, 1000, 1000)).toHaveLength(1);
  });

  it("counts every change, so physics knows to rebuild", () => {
    const l = level({ platforms: [line(0, 400, 500)] });
    const v0 = l.holesVersion();
    l.addHole(1, wordHole(100, 40));
    l.removeHole(1);
    l.removeHole(1); // nothing to remove: no change
    expect(l.holesVersion()).toBe(v0 + 2);
  });
});

describe("solids found after the level was built (ADR-024, decision 6: the rest of the page joins after playable)", () => {
  it("are found like the first ones, and the wizard lands on one", () => {
    const world = createWorld(level({ platforms: [line(0, 1000, 700)] }), TUNING, { x: 100, y: 400 });
    world.level.addSolids([{ x: 0, y: 500, w: 400, h: 40, blockId: -1 }]);
    expect(world.level.solidsIn(0, 450, 400, 520).map((s) => s.id)).toEqual([0]);
    expect(world.level.solids).toHaveLength(1);
    run(world, 1);
    expect(feet(world)).toBeCloseTo(500);
  });
});

describe("the wizard and holes", () => {
  const standing = (x: number) => {
    const world = createWorld(level({ platforms: [line(0, 1000, 500), line(0, 1000, 700)] }), TUNING, { x, y: 400 });
    run(world, 1);
    expect(feet(world)).toBeCloseTo(500);
    return world;
  };

  it("falls through a hole wider than his feet box", () => {
    const world = standing(100); // feet 100–118
    world.tuning = { ...TUNING, ledgeReach: 0 }; // the cut ends out of reach (B2-04: a hole wider than he is has ledges)
    world.level.addHole(1, wordHole(95, 30));
    run(world, 1);
    expect(feet(world)).toBeCloseTo(700);
  });

  it("stands over a gap narrower than his feet box (a one-letter hole)", () => {
    const world = standing(100);
    world.level.addHole(1, wordHole(104, 8));
    run(world, 1);
    expect(feet(world)).toBeCloseTo(500);
  });

  it("walks over a narrow gap and drops into a wide one", () => {
    const narrow = standing(100);
    narrow.level.addHole(1, wordHole(160, 8));
    run(narrow, 0.6, [{ t: "move", x: 1 }]);
    expect(feet(narrow)).toBeCloseTo(500);
    expect(narrow.wizard.x).toBeGreaterThan(170);

    const wide = standing(100);
    wide.level.addHole(1, wordHole(160, 40));
    run(wide, 0.6, [{ t: "move", x: 1 }]);
    run(wide, 1, [{ t: "move", x: 0 }]);
    expect(feet(wide)).toBeCloseTo(700);
  });

  it("doesn't land in a hole, and lands again once it heals", () => {
    const l = level({ platforms: [line(0, 1000, 500), line(0, 1000, 700)] });
    l.addHole(1, wordHole(90, 40));
    const world = createWorld(l, { ...TUNING, ledgeReach: 0 }, { x: 100, y: 300 }); // the cut ends out of reach (B2-04)
    run(world, 1);
    expect(feet(world)).toBeCloseTo(700);
    l.removeHole(1);
    const again = createWorld(l, TUNING, { x: 100, y: 300 });
    run(again, 1);
    expect(feet(again)).toBeCloseTo(500);
  });

  it("stays deterministic with holes added between steps", () => {
    const trace = () => {
      const world = standing(100);
      const out: number[] = [];
      for (let i = 0; i < 120; i++) {
        if (i === 30) world.level.addHole(1, wordHole(150, 40));
        if (i === 90) world.level.removeHole(1);
        step(world, i === 0 ? [{ t: "move", x: 1 }] : [], FIXED_DT);
        out.push(world.wizard.x, world.wizard.y);
      }
      return out;
    };
    expect(trace()).toEqual(trace());
  });
});

describe("props and holes", () => {
  const settle = (holeX: number | null) => {
    const l = level({ platforms: [line(0, 1000, 500), line(0, 1000, 700)] });
    if (holeX !== null) l.addHole(1, wordHole(holeX, 60));
    const physics = createPhysics({ level: l, physics: PHYS, gravityPx: 2200, rng: seededRng(1) });
    const id = physics.addProp({ kind: "word", x: 200, y: 450, w: 30, h: 16 })!;
    physics.throwProp(id, 0, 0);
    for (let i = 0; i < 180; i++) physics.step();
    return physics.prop(id);
  };
  /** Both lines are block 0, 200 px apart: its pocket's floor is 900 (ADR-031, decision 7). */
  const POCKET_REST = 900 - 8;

  it("lands on the line where there's no hole", () => {
    expect(settle(null)).toMatchObject({ plane: "play" });
    expect(settle(null).y).toBeCloseTo(492, 0);
  });

  // Through a hole it fits, it goes behind the page (ADR-031, PL6): it rests in its block's
  // pocket, not on the line below (before the planes, it fell to the next line in Play).
  it("falls through a hole wider than itself, behind the page", () => {
    expect(settle(170).plane).toBe("back");
    expect(settle(170).y).toBeCloseTo(POCKET_REST, 0);
  });

  it("falls through a hole made after it came to rest, behind the page", () => {
    const l = level({ platforms: [line(0, 1000, 500), line(0, 1000, 700)] });
    const physics = createPhysics({ level: l, physics: PHYS, gravityPx: 2200, rng: seededRng(1) });
    const id = physics.addProp({ kind: "word", x: 200, y: 450, w: 30, h: 16 })!;
    physics.throwProp(id, 0, 0);
    for (let i = 0; i < 180; i++) physics.step();
    expect(physics.prop(id).y).toBeCloseTo(492, 0);
    l.addHole(1, wordHole(170, 60));
    for (let i = 0; i < 180; i++) physics.step();
    expect(physics.prop(id).plane).toBe("back");
    expect(physics.prop(id).y).toBeCloseTo(POCKET_REST, 0);
  });
});

// P3 B3: a frame's side is a row of segments; when some come off, their part of the side's
// collider goes with them, and the rest stays (`solid-span`, as `rule-span` does for a rule).
describe("P3 B3: a solid cut by a span hole", () => {
  const side = { x: 100, y: 100, w: 6, h: 120, source: 7, blockId: -1 };
  const top = { x: 100, y: 100, w: 120, h: 8, source: 8, blockId: -1 };
  const level = () => buildLevel({ platforms: [], solids: [side, top], width: 1000, height: 1000, contentEmPx: 16 });
  const boxes = (l: ReturnType<typeof level>, id: number) =>
    l.solidsIn(0, 0, 1000, 1000).filter((s) => s.id === id).map(({ x, y, w, h }) => ({ x, y, w, h }));
  it("a vertical side loses only its holed span, in place, keeping its id; others stay whole", () => {
    const l = level();
    l.addHole(1, [{ x: 100, y: 140, w: 6, h: 40 }], { source: 7, surface: "solid-span" });
    expect(boxes(l, 0)).toEqual([{ x: 100, y: 100, w: 6, h: 40 }, { x: 100, y: 180, w: 6, h: 40 }]);
    expect(boxes(l, 1)).toEqual([{ x: 100, y: 100, w: 120, h: 8 }]);
    expect(l.solidsIn(100, 150, 106, 170)).toEqual([]);
  });
  it("a horizontal solid loses its span along x; two holes leave three pieces; all of it, none", () => {
    const l = level();
    l.addHole(1, [{ x: 130, y: 100, w: 20, h: 8 }], { source: 8, surface: "solid-span" });
    l.addHole(2, [{ x: 170, y: 100, w: 20, h: 8 }], { source: 8, surface: "solid-span" });
    expect(boxes(l, 1)).toEqual([{ x: 100, y: 100, w: 30, h: 8 }, { x: 150, y: 100, w: 20, h: 8 }, { x: 190, y: 100, w: 30, h: 8 }]);
    l.addHole(3, [{ x: 100, y: 100, w: 120, h: 8 }], { source: 8, surface: "solid-span" });
    expect(boxes(l, 1)).toEqual([]);
    l.removeHole(3); l.removeHole(2); l.removeHole(1);
    expect(boxes(l, 1)).toEqual([{ x: 100, y: 100, w: 120, h: 8 }]);
  });
  it("a span hole of another source, or off the solid's cross-section, cuts nothing", () => {
    const l = level();
    l.addHole(1, [{ x: 100, y: 140, w: 6, h: 40 }], { source: 8, surface: "solid-span" });
    l.addHole(2, [{ x: 101, y: 140, w: 3, h: 40 }], { source: 7, surface: "solid-span" });
    expect(boxes(l, 0)).toEqual([{ x: 100, y: 100, w: 6, h: 120 }]);
  });
});
