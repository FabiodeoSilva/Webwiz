import { describe, expect, it } from "vitest";
import type { PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, type PlatformInput, type SolidInput } from "../src/level.js";
import { createPhysics, PX_PER_M } from "../src/physics.js";

// The engine takes content's numbers as input (sim imports content for types only).
const DEFAULT_PROP_PHYSICS: PropPhysics = {
  density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 },
  friction: 0.6,
  restitution: 0,
  throwSpeedMax: 1400,
  throwSpin: 6,
  staticMarginPx: 160,
  maxStaticBodies: 300,
  maxDynamicProps: 30,
};
const GRAVITY_PX = 2200;

const line = (y: number, x0 = 0, x1 = 1000, blockId = 0): PlatformInput => ({ x0, x1, y, blockId, charStart: 0, charEnd: 10, kind: "line" });
const level = (platforms: PlatformInput[], solids: SolidInput[] = [], height = 2000) =>
  buildLevel({ platforms, solids, width: 1000, height, contentEmPx: 14 });

const setup = (lv = level([line(500)]), seed = 1, physics: PropPhysics = DEFAULT_PROP_PHYSICS) =>
  createPhysics({ level: lv, physics, gravityPx: GRAVITY_PX, rng: seededRng(seed) });

const run = (p: ReturnType<typeof setup>, steps: number) => {
  for (let i = 0; i < steps; i++) p.step();
};

describe("prop physics (Section 5.8)", () => {
  it("is deterministic: the same seed and inputs give the same states, byte for byte", () => {
    const scenario = (seed: number) => {
      const p = setup(level([line(500), line(300, 200, 600), line(700)], [{ x: 600, y: 400, w: 80, h: 100, blockId: 1 }]), seed);
      const ids = [0, 1, 2, 3, 4].map((i) => p.addProp({ kind: "word", x: 100 + i * 150, y: 100, w: 40, h: 16 })!);
      ids.forEach((id, i) => p.throwProp(id, 300 - i * 150, -200 + i * 60));
      const trace: string[] = [];
      for (let i = 0; i < 240; i++) {
        p.step();
        trace.push(JSON.stringify(p.props()));
      }
      return trace;
    };
    expect(scenario(7)).toEqual(scenario(7));
    expect(scenario(7)).not.toEqual(scenario(8)); // the throw's spin comes from the generator
  });

  it("lands a dropped prop on a line from above, and it settles to sleep", () => {
    const p = setup();
    const id = p.addProp({ kind: "word", x: 500, y: 400, w: 40, h: 16 })!;
    p.throwProp(id, 0, 0);
    run(p, 300);
    const s = p.prop(id);
    expect(Math.abs(s.y + s.h / 2 - 500)).toBeLessThan(1.5); // Planck's skin and slop, under a px
    expect(s.mode).toBe("resting");
    expect(s.sleeping).toBe(true);
  });

  it("passes up through a line (one-way) and lands on it coming down", () => {
    const p = setup();
    const id = p.addProp({ kind: "word", x: 500, y: 560, w: 40, h: 16 })!;
    p.throwProp(id, 0, -900);
    let highest = Infinity;
    for (let i = 0; i < 400; i++) {
      p.step();
      highest = Math.min(highest, p.prop(id).y);
    }
    expect(highest).toBeLessThan(450); // went above the line
    const s = p.prop(id);
    expect(Math.abs(s.y + s.h / 2 - 500)).toBeLessThan(1.5); // and came to rest on it
  });

  it("doesn't drop a prop through the end of a line while it's still over the line (slice 3f)", () => {
    // Found by the tunneling measurement: a prop tipping at a line's end tilts, its
    // lowest corner hangs past the end, below the line, and the one-way rule used to
    // switch the contact off with most of the prop still over the line.
    const drops: string[] = [];
    for (const w of [10, 60, 300]) {
      for (let inside = 1; inside <= 8; inside++) {
        for (let seed = 1; seed <= 12; seed++) {
          const p = setup(level([line(500, 0, 400)]), seed);
          const id = p.addProp({ kind: "word", x: 400 - inside, y: 500 - 10 - 0.01, w, h: 20 })!;
          p.throwProp(id, 20, 0); // a nudge toward the end, and the generator's spin
          for (let i = 0; i < 120; i++) {
            p.step();
            const st = p.prop(id);
            if (st.y <= 500) continue;
            // The first moment its centre is below the line: past the end, it fell off.
            if (st.x <= 400) drops.push(`${w}px, ${inside}px inside, seed ${seed}, step ${i}`);
            break;
          }
        }
      }
    }
    expect(drops).toEqual([]);
  });

  it("stops at solids from any side", () => {
    const p = setup(level([], [{ x: 600, y: 0, w: 100, h: 2000, blockId: 1 }]));
    const id = p.addProp({ kind: "image", x: 500, y: 1900, w: 40, h: 40 })!;
    p.throwProp(id, 1000, 0);
    run(p, 120);
    expect(p.prop(id).x + 20).toBeLessThanOrEqual(601);
  });

  it("keeps props inside the page: sides and bottom are walls", () => {
    const p = setup(level([]));
    const id = p.addProp({ kind: "word", x: 50, y: 1900, w: 40, h: 16 })!;
    p.throwProp(id, -1400, 0);
    run(p, 120);
    expect(p.prop(id).x - 20).toBeGreaterThanOrEqual(-1);
    expect(p.prop(id).y + 8).toBeLessThanOrEqual(2001);
  });

  it("carries kinematically: the prop goes where it's taken and stays", () => {
    const p = setup();
    const id = p.addProp({ kind: "heading", x: 100, y: 100, w: 200, h: 30 })!;
    p.carry(id, 160, 80);
    p.step();
    expect(p.prop(id)).toMatchObject({ x: expect.closeTo(160, 5), y: expect.closeTo(80, 5), mode: "carried" });
    run(p, 30);
    expect(p.prop(id)).toMatchObject({ x: expect.closeTo(160, 5), y: expect.closeTo(80, 5) });
  });

  it("caps a throw at the lower of throwSpeedMax and the ADR-001 speed cap", () => {
    const p = setup();
    expect(p.speedCapPx).toBe(Math.min(DEFAULT_PROP_PHYSICS.throwSpeedMax, 511 * 14));
    const id = p.addProp({ kind: "word", x: 500, y: 100, w: 40, h: 16 })!;
    p.throwProp(id, 1e6, 0);
    expect(Math.hypot(p.prop(id).vx, p.prop(id).vy)).toBeCloseTo(p.speedCapPx, 3);
  });

  it("weighs a prop as area × the density for its kind", () => {
    const p = setup();
    const id = p.addProp({ kind: "image", x: 500, y: 100, w: 64, h: 32 })!;
    const expected = (64 / PX_PER_M) * (32 / PX_PER_M) * DEFAULT_PROP_PHYSICS.density.image;
    expect(p.mass(id)).toBeCloseTo(expected, 6);
    p.throwProp(id, 0, 0);
    expect(p.mass(id)).toBeCloseTo(expected, 6);
  });

  it(`refuses a prop past maxDynamicProps (${DEFAULT_PROP_PHYSICS.maxDynamicProps})`, () => {
    const p = setup();
    const ids = Array.from({ length: DEFAULT_PROP_PHYSICS.maxDynamicProps }, (_, i) => p.addProp({ kind: "word", x: 20 + i * 30, y: 100, w: 20, h: 10 }));
    expect(ids.every((id) => id !== null)).toBe(true);
    expect(p.addProp({ kind: "word", x: 500, y: 200, w: 20, h: 10 })).toBeNull();
    p.removeProp(ids[0]!);
    expect(p.addProp({ kind: "word", x: 500, y: 200, w: 20, h: 10 })).not.toBeNull();
  });

  it("builds static bodies only near props, and never more than maxStaticBodies", () => {
    // 2000 lines, 1 px apart near the top: a prop there wants far more than the cap.
    const lines = Array.from({ length: 2000 }, (_, i) => line(400 + i * 0.5, 0, 1000, i));
    const p = setup(level(lines, [], 5000));
    p.step();
    expect(p.statics()).toEqual({ alive: 0, wanted: 0 }); // no props, no statics
    const id = p.addProp({ kind: "word", x: 500, y: 600, w: 40, h: 16 })!;
    p.throwProp(id, 0, 0);
    p.step();
    expect(p.statics().wanted).toBeGreaterThan(DEFAULT_PROP_PHYSICS.maxStaticBodies);
    expect(p.statics().alive).toBe(DEFAULT_PROP_PHYSICS.maxStaticBodies);
    const far = setup(level([line(1800)]));
    const id2 = far.addProp({ kind: "word", x: 500, y: 100, w: 40, h: 16 })!;
    far.throwProp(id2, 0, 0);
    far.step();
    expect(far.statics().alive).toBe(0); // the line is 1700 px away
  });
});
