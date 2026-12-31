import { describe, expect, it } from "vitest";
import type { ForceField, PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics, createWorld, defaultMatterMaterial, extraFields, fieldAt, gravityField, gravityOf, isForceField,
  MAX_FIELDS, step, validFields, type MatterAssembly } from "../src/index.js";
import { TUNING } from "./support/movement.js";

// P2 A5: force fields. Sim imports content for types only, so the numbers are injected here.
const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 },
  friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 30, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const PIECES: PiecePhysics = { maxPieces: 60, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450,
  minAreaPx2: 720, neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7,
  strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6 };
const G = 2200;
const line = (y: number, x0 = 0, x1 = 1000) => ({ x0, x1, y, blockId: 0, charStart: 0, charEnd: 10, kind: "line" as const });
const level = (platforms = [line(500), line(300, 200, 600), line(700)]) =>
  buildLevel({ platforms, solids: [{ x: 600, y: 400, w: 80, h: 100, blockId: 1 }], width: 1000, height: 1000, contentEmPx: 16 });
const physics = (fields?: readonly ForceField[], lv = level()) =>
  createPhysics({ level: lv, physics: PROPS, gravityPx: G, rng: seededRng(5), pieces: PIECES, ...(fields ? { fields } : {}) });

/** Five seeded throws over 240 steps: every prop's state after each step. */
const trace = (p: ReturnType<typeof physics>, mid?: (p: ReturnType<typeof physics>) => void) => {
  const ids = [0, 1, 2, 3, 4].map((i) => p.addProp({ kind: "word", x: 100 + i * 150, y: 100, w: 40, h: 16 })!);
  ids.forEach((id, i) => p.throwProp(id, 300 - i * 150, -200 + i * 60));
  const out: string[] = [];
  for (let i = 0; i < 240; i++) {
    if (i === 120) mid?.(p);
    p.step();
    out.push(JSON.stringify(p.props()));
  }
  return out;
};

describe("force fields: data and the guard", () => {
  it("accepts the three kinds, optionally boxed, and refuses anything else", () => {
    expect(isForceField(gravityField(G))).toBe(true);
    expect(isForceField({ kind: "radial", x: 0, y: 0, strength: 10, core: 4, box: { x: 0, y: 0, w: 10, h: 10 } })).toBe(true);
    expect(isForceField({ kind: "swirl", x: 0, y: 0, strength: -10, core: 0 })).toBe(true);
    for (const bad of [null, 3, {}, { kind: "vortex", x: 0, y: 0, strength: 1, core: 0 }, { kind: "uniform", ax: NaN, ay: 0 },
      { kind: "uniform", ax: 0, ay: "1" }, { kind: "radial", x: 0, y: 0, strength: 1, core: -1 }, { kind: "radial", x: 0, y: 0, strength: 1 },
      { kind: "uniform", ax: 0, ay: 0, box: { x: 0, y: 0, w: 0, h: 5 } }, { kind: "uniform", ax: 0, ay: 0, box: { x: 0, y: 0, w: Infinity, h: 5 } }])
      expect(isForceField(bad)).toBe(false);
    expect(validFields(Array.from({ length: MAX_FIELDS }, () => gravityField(1)))).toBe(true);
    expect(validFields(Array.from({ length: MAX_FIELDS + 1 }, () => gravityField(1)))).toBe(false);
  });

  it("splits gravity's kind (unboxed uniform) from the rest, and sums accelerations at a point", () => {
    const boxed: ForceField = { kind: "uniform", ax: 50, ay: 0, box: { x: 0, y: 0, w: 100, h: 100 } };
    const radial: ForceField = { kind: "radial", x: 500, y: 500, strength: 300, core: 10 };
    const swirl: ForceField = { kind: "swirl", x: 500, y: 500, strength: 200, core: 10 };
    const all = [gravityField(G), { kind: "uniform", ax: 7, ay: 1 } as ForceField, boxed, radial, swirl];
    expect(gravityOf(all)).toEqual({ ax: 7, ay: G + 1 });
    expect(extraFields(all)).toEqual([boxed, radial, swirl]);
    expect(fieldAt([boxed], 50, 50)).toEqual({ ax: 50, ay: 0 });
    expect(fieldAt([boxed], 100, 50)).toEqual({ ax: 0, ay: 0 }); // the box's far edge is outside
    expect(fieldAt([radial], 700, 500)).toEqual({ ax: -300, ay: 0 }); // toward the point
    expect(fieldAt([radial], 505, 500)).toEqual({ ax: 0, ay: 0 }); // within the core
    expect(fieldAt([swirl], 700, 500)).toEqual({ ax: 0, ay: 200 }); // right of the centre, turning clockwise: down
    expect(fieldAt([swirl], 500, 300)).toEqual({ ax: 200, ay: 0 }); // above it: rightward
  });
});

describe("force fields in the physics", () => {
  it("the default field reproduces today's traces exactly", () => {
    const today = trace(physics());
    expect(trace(physics([gravityField(G)]))).toEqual(today);
    // Set while it runs, the same field changes nothing.
    expect(trace(physics(), (p) => expect(p.setFields([gravityField(G)])).toBe(true))).toEqual(today);
    // A field that differs does change it (the trace is sensitive).
    expect(trace(physics([gravityField(G), { kind: "uniform", ax: 0, ay: 0, box: { x: 0, y: 0, w: 1, h: 1 } }, { kind: "uniform", ax: 40, ay: 0, box: { x: 0, y: 0, w: 1000, h: 1000 } }]))).not.toEqual(today);
  });

  it("refuses invalid fields, changing nothing", () => {
    expect(() => physics([{ kind: "radial" } as unknown as ForceField])).toThrow();
    const p = physics();
    const before = trace(physics());
    expect(p.setFields([{ kind: "uniform", ax: NaN, ay: 0 }])).toBe(false);
    expect(trace(p)).toEqual(before);
  });

  const orbit = (seed: number) => {
    const p = createPhysics({ level: buildLevel({ platforms: [], solids: [], width: 1000, height: 1000, contentEmPx: 16 }),
      physics: PROPS, gravityPx: G, rng: seededRng(seed), pieces: PIECES });
    // A loose word: one atom struck off the page.
    const material = { ...defaultMatterMaterial(PROPS, PIECES), attachmentFloorKg: 0, bondFloorKg: 0 };
    const assembly: MatterAssembly = { fracture: { mode: "shatter", count: 1, threshold: { basis: "total-mass", speed: 8 } }, propKind: "word" };
    const id = p.addCompound([{ key: "w", x: 500, y: 300, w: 40, h: 16, material }], undefined, assembly)!;
    expect(p.strike({ from: { x: 470, y: 300 }, to: { x: 495, y: 300 }, v: { x: 1000, y: 0 }, mass: 2 })).toMatchObject({ hit: "piece", loose: id });
    const a = 800;
    const r = 200;
    expect(p.setFields([{ kind: "radial", x: 500, y: 500, strength: a, core: 1 }])).toBe(true); // no gravity
    p.throwProp(id, Math.sqrt(a * r), 0); // circular speed at r
    const radii: number[] = [];
    const states: string[] = [];
    for (let i = 0; i < 600; i++) {
      p.step();
      const s = p.prop(id);
      radii.push(Math.hypot(s.x - 500, s.y - 500));
      states.push(JSON.stringify(s));
    }
    return { radii, states, swept: p.prop(id) };
  };

  it("a radial field pulls a loose word into orbit around a point, deterministically", () => {
    const run = orbit(9);
    // Ten seconds, about three turns (period 2πr/v ≈ 3.1 s): it stays on its circle.
    expect(Math.min(...run.radii)).toBeGreaterThan(190);
    expect(Math.max(...run.radii)).toBeLessThan(210);
    // It goes round: it is below the centre at some point and back above it.
    expect(run.states.some((s) => JSON.parse(s).y > 650)).toBe(true);
    expect(orbit(9).states).toEqual(run.states);
  });

  it("gives a force to awake bodies only: a sleeping one stays where it is", () => {
    const p = physics(undefined, level([line(500)]));
    const resting = [0, 1, 2].map((i) => p.addProp({ kind: "word", x: 200 + i * 100, y: 480, w: 40, h: 16 })!);
    for (const id of resting) p.throwProp(id, 0, 0); // let go on the line
    for (let i = 0; i < 300; i++) p.step();
    expect(resting.every((id) => p.prop(id).mode === "resting" && p.prop(id).sleeping)).toBe(true);
    const at = resting.map((id) => p.prop(id).x);
    const flyer = p.addProp({ kind: "word", x: 100, y: 100, w: 40, h: 16 })!;
    p.throwProp(flyer, 0, 0);
    expect(p.setFields([gravityField(G), { kind: "uniform", ax: 3000, ay: 0, box: { x: 0, y: 0, w: 1000, h: 1000 } }])).toBe(true); // past friction's hold (0.6 g)
    const x0 = p.prop(flyer).x;
    for (let i = 0; i < 20; i++) p.step();
    expect(p.prop(flyer).x).toBeGreaterThan(x0 + 150); // ½·3000·(1/3)² ≈ 167 px
    expect(resting.map((id) => p.prop(id).x)).toEqual(at);
  });
});

describe("Jay feels a field through his external velocity (ADR-029)", () => {
  const world = () => createWorld(buildLevel({ platforms: [line(600)], solids: [], width: 1000, height: 1000, contentEmPx: 16 }), TUNING, { x: 400, y: 100 });
  it("pushes him in the air, and doesn't pull him through what he stands on", () => {
    const a = world();
    const b = world();
    b.field = { ax: 900, ay: 0 };
    step(a, [], 1 / 60);
    step(b, [], 1 / 60);
    expect(b.wizard.vx - a.wizard.vx).toBeCloseTo(900 / 60, 6);
    // Standing: a pull down adds nothing to his fall, a pull up lifts him.
    const c = world();
    for (let i = 0; i < 120; i++) step(c, [], 1 / 60);
    expect(c.wizard.contact.kind).toBe("ground");
    const y = c.wizard.y;
    c.field = { ax: 0, ay: 5000 };
    for (let i = 0; i < 4; i++) {
      step(c, [], 1 / 60);
      expect(c.wizard.y).toBe(y);
      expect(c.wizard.vy).toBe(0); // nothing builds up to plunge him off the next edge
      expect(c.wizard.contact.kind).toBe("ground");
    }
    c.field = { ax: 0, ay: -5000 };
    step(c, [], 1 / 60);
    expect(c.wizard.vy).toBeLessThan(0);
  });
});
