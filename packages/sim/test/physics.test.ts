import { describe, expect, it, vi } from "vitest";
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
  hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05,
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

/** Five seeded throws over 240 steps; the trace is every prop's state after each step. */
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

describe("prop physics (Section 5.8)", () => {
  it("is deterministic: the same seed and inputs give the same states, byte for byte", () => {
    expect(scenario(7)).toEqual(scenario(7));
    expect(scenario(7)).not.toEqual(scenario(8)); // the throw's spin comes from the generator
  });

  it("ignores Planck's profiling clock: a constant Date.now gives the same trace (rule 3's exception)", () => {
    const real = scenario(7);
    const clock = vi.spyOn(Date, "now").mockReturnValue(0);
    try {
      const frozen = scenario(7);
      expect(clock).toHaveBeenCalled(); // Planck does read the clock, so the stub is exercised
      expect(frozen).toEqual(real);
    } finally {
      clock.mockRestore();
    }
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

  it("wakes a cut support without disturbing sleepers on another platform", () => {
    const lv = level([line(500, 0, 400), line(500, 600, 1000)]);
    const p = setup(lv);
    const drop = (x: number) => {
      const id = p.addProp({ kind: "word", x, y: 400, w: 40, h: 16 })!;
      p.throwProp(id, 0, 0);
      return id;
    };
    const near = drop(200), far = drop(800);
    run(p, 300);
    expect(p.prop(near).sleeping && p.prop(far).sleeping).toBe(true);
    lv.addHole(1, [{ x: 100, y: 490, w: 200, h: 20 }]);
    run(p, 10);
    expect(p.prop(near).y).toBeGreaterThan(500);
    expect(p.prop(far).sleeping).toBe(true);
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

  it("a prop put down under a line it was resting on isn't held by that line from below: it rests on the lower line and sleeps", () => {
    // Found in grab.spec under load: a heading as tall as the line spacing rested on the
    // upper line, then was put down on the lower one, its top grazing the upper. The
    // upper contact kept its "on top" verdict across the move, so the line pressed it down
    // from above and Planck's time of impact woke it every step: it never slept.
    const p = setup(level([line(474), line(500)]));
    const id = p.addProp({ kind: "heading", x: 500, y: 400, w: 57, h: 26 })!;
    p.placeProp(id, 500, 474 - 13);
    run(p, 120);
    expect(p.prop(id).sleeping, "rests on the upper line first").toBe(true);
    p.placeProp(id, 500, 500 - 13);
    run(p, 120);
    const s = p.prop(id);
    expect(Math.abs(s.y + s.h / 2 - 500), "on the lower line").toBeLessThan(1.5);
    expect(s.sleeping, "asleep").toBe(true);
    expect(s.mode).toBe("resting");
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

  it("lands a prop that reaches a line's end from the side while still on top of it (slice 3f)", () => {
    // Found by the tunneling measurement on CI's United States: a small prop thrown at
    // 60° whose corner crosses the line's start 0.5 px above it. Planck's time of
    // impact missed it, the contact began with the part over the line 2.1 px into it,
    // past the 2 px tolerance, and the prop slipped under the line's end.
    // The measured case: the line at y 10,500.3125 from x 264, the next one 26 px below,
    // the start 40.86 px left of the line's start and 31.12 px above it; swept finely in
    // height around it, with the generator's spin.
    const Y = 10500.3125;
    const through: string[] = [];
    for (let k = 0; k < 300; k++) {
      const p = setup(level([line(Y, 264, 1000), line(Y + 26, 264, 1000)], [], 11000), k + 1);
      const cx = 264 - 40.858;
      const cy = Y - 31.117 + (k - 150) * 0.02;
      const id = p.addProp({ kind: "word", x: cx, y: cy, w: 10, h: 16 })!;
      p.throwProp(id, Math.sin(Math.PI / 3) * 1400, Math.cos(Math.PI / 3) * 1400);
      let onTop = false;
      for (let i = 0; i < 30; i++) {
        p.step();
        const st = p.prop(id);
        const half = { x: (Math.abs(Math.cos(st.angle)) * 10 + Math.abs(Math.sin(st.angle)) * 16) / 2, y: (Math.abs(Math.sin(st.angle)) * 10 + Math.abs(Math.cos(st.angle)) * 16) / 2 };
        if (st.y > Y) {
          if (onTop && st.x >= 264) through.push(`start ${cx.toFixed(2)},${cy.toFixed(2)} step ${i}`);
          break;
        }
        onTop = st.x + half.x > 264 && st.y + half.y <= Y + 2.5;
      }
    }
    expect(through).toEqual([]);
  });

  it("lands a prop whose corner passes through a line's end while on top of it (slice 3f)", () => {
    // Found by the tunneling measurement on Mount Everest: the prop's lowest corner
    // passes within 0.1 px of the line's start. Box2D clips the prop's bottom face to
    // the line and keeps under two points, so the impact pose has no manifold: the
    // contact is skipped for the step and begins only once the prop's centre is below
    // the line, where the two-sided edge pushes it down. The measured case: the start
    // 46.21 px left of the line's start and 34.88 px above it, the next line 38.72 px
    // below; swept finely in height around it, with the generator's spin.
    const Y = 11622.109375;
    const through: string[] = [];
    for (let k = 0; k < 400; k++) {
      const p = setup(level([line(Y, 264, 405.828125), line(Y + 38.71875, 264, 696.3)], [], 12000), k + 1);
      const cx = 264 - 46.2053;
      const cy = Y - 34.8836 + (k - 200) * 0.01;
      const id = p.addProp({ kind: "word", x: cx, y: cy, w: 10, h: 16 })!;
      p.throwProp(id, Math.sin(Math.PI / 3) * 1400, Math.cos(Math.PI / 3) * 1400);
      let onTop = false;
      for (let i = 0; i < 30; i++) {
        p.step();
        const st = p.prop(id);
        const half = { x: (Math.abs(Math.cos(st.angle)) * 10 + Math.abs(Math.sin(st.angle)) * 16) / 2, y: (Math.abs(Math.sin(st.angle)) * 10 + Math.abs(Math.cos(st.angle)) * 16) / 2 };
        if (st.y > Y) {
          if (onTop && st.x >= 264 && st.x <= 405.828125) through.push(`start ${cx.toFixed(2)},${cy.toFixed(2)} seed ${k + 1} step ${i}`);
          break;
        }
        onTop = st.x + half.x > 264 && st.y + half.y <= Y + 2.5;
      }
    }
    expect(through).toEqual([]);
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

  for (const regrab of [false,true]) it(`does not launch a resting pile while ${regrab?"regrabbing":"carrying a new prop"}`, () => {
    const simulate = (sweep: boolean) => {
      const p = setup();
      const hand = p.addProp({ kind:"heading", x:100, y:485, w:60, h:24 })!;
      if (regrab) p.placeProp(hand,100,485);
      const pile = [490,470,450].map(y=>{
        const id=p.addProp({kind:"word",x:300,y,w:50,h:20})!;
        p.placeProp(id,300,y);
        return id;
      });
      run(p,240);
      expect(pile.every(id=>p.prop(id).sleeping)).toBe(true);
      // Pickup/hand motion deliberately crosses the stack, then lifts
      // through it. Compare against an otherwise identical idle pile.
      for (const [x,y] of [[270,485],[300,475],[300,450],[300,425],[350,400]]) {
        p.carry(hand,sweep?x!:100,sweep?y!:485);
        p.step();
        p.step();
      }
      return pile.map(id=>p.prop(id));
    };
    expect(simulate(true)).toEqual(simulate(false));
  });

  it("restores prop contacts when a held object is thrown", () => {
    const p=setup(level([line(500)]),1,{...DEFAULT_PROP_PHYSICS,throwSpin:0});
    const target=p.addProp({kind:"word",x:300,y:490,w:40,h:20})!;
    p.placeProp(target,300,490);
    run(p,120);
    const hand=p.addProp({kind:"heading",x:200,y:490,w:40,h:20})!;
    p.carry(hand,220,490);
    p.step();
    p.throwProp(hand,700,0);
    run(p,20);
    expect(p.prop(target).x).toBeGreaterThan(310);
  });

  it("restores prop contacts when a held object is put down on another", () => {
    const p=setup();
    const base=p.addProp({kind:"heading",x:300,y:490,w:80,h:20})!;
    p.placeProp(base,300,490);
    run(p,120);
    const hand=p.addProp({kind:"word",x:100,y:450,w:30,h:20})!;
    p.carry(hand,300,450);
    p.step();
    p.placeProp(hand,300,450);
    run(p,180);
    expect(Math.abs(p.prop(hand).y-470)).toBeLessThan(2);
    expect(p.prop(hand).mode).toBe("resting");
  });

  it("puts a carried prop down upright, at rest, standing on the line (ADR-024, decision 1)", () => {
    const p = setup();
    const id = p.addProp({ kind: "word", x: 100, y: 100, w: 40, h: 16 })!;
    p.carry(id, 160, 80);
    p.step();
    p.placeProp(id, 300, 500 - 8);
    expect(p.prop(id)).toMatchObject({ x: 300, y: 492, angle: 0, vx: 0, vy: 0 });
    expect(p.prop(id).mode).not.toBe("carried");
    run(p, 120);
    const s = p.prop(id);
    expect(s.x).toBeCloseTo(300, 0);
    expect(Math.abs(s.y + s.h / 2 - 500)).toBeLessThan(1.5);
    expect(Math.abs(s.angle)).toBeLessThan(0.01);
    expect(s.mode).toBe("resting");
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

  it("moves to a rescan's level: props land on the new lines", () => {
    const p = setup(level([line(500)]));
    const id = p.addProp({ kind: "word", x: 500, y: 400, w: 40, h: 16 })!;
    p.throwProp(id, 0, 0);
    run(p, 120);
    expect(Math.abs(p.prop(id).y + 8 - 500)).toBeLessThan(1.5);
    p.setLevel(level([line(700)])); // the text moved down 200 px
    run(p, 120);
    expect(Math.abs(p.prop(id).y + 8 - 700)).toBeLessThan(1.5);
  });
  describe("hits (ADR-021, decision 2; plan E)", () => {
    const drain = (p: ReturnType<typeof setup>, steps: number) => {
      const all: ReturnType<ReturnType<typeof setup>["takeHits"]> = [];
      for (let i = 0; i < steps; i++) {
        p.step();
        all.push(...p.takeHits());
      }
      return all;
    };

    it("reports one hit when a dropped prop lands on a line: where, on what, how fast", () => {
      const p = setup(level([line(500, 0, 1000, 7)]));
      const id = p.addProp({ kind: "word", x: 300, y: 400, w: 40, h: 16 })!;
      p.throwProp(id, 0, 0);
      const hits = drain(p, 120);
      expect(hits).toHaveLength(1);
      const [hit] = hits;
      expect(hit).toMatchObject({ prop: id, on: "platform", id: 0, blockId: 7 });
      expect(hit!.x).toBeCloseTo(300, 0);
      expect(hit!.y).toBe(500);
      expect(hit!.speed).toBeGreaterThan(400); // ~92 px of fall at 2200 px/s²
    });

    it("reports a hit on a solid at the face it met", () => {
      const p = setup(level([], [{ x: 600, y: 0, w: 100, h: 2000, blockId: -1 }]));
      const id = p.addProp({ kind: "image", x: 500, y: 1900, w: 40, h: 40 })!;
      p.throwProp(id, 1000, 0);
      const hits = drain(p, 60).filter((h) => h.on === "solid");
      expect(hits).toHaveLength(1);
      expect(hits[0]).toMatchObject({ prop: id, on: "solid", id: 0, blockId: -1 });
      expect(hits[0]!.x).toBe(600);
      expect(hits[0]!.y).toBeGreaterThan(1850);
    });

    it("reports nothing for a soft touch, a line passed from below, or the page's walls", () => {
      const p = setup(level([line(500), line(300, 0, 1000)]));
      const soft = p.addProp({ kind: "word", x: 100, y: 492 - 1, w: 40, h: 16 })!; // 1 px above the line
      p.throwProp(soft, 0, 0);
      const up = p.addProp({ kind: "word", x: 600, y: 480, w: 40, h: 16 })!;
      p.throwProp(up, 0, -1100); // rises through the line at 300, falls back onto it
      const wall = p.addProp({ kind: "word", x: 900, y: 200, w: 40, h: 16 })!;
      p.throwProp(wall, 1400, 0);
      const hits = drain(p, 180);
      expect(hits.filter((h) => h.prop === soft)).toEqual([]);
      // The rising prop hits the line at 300 only on its way down.
      expect(hits.filter((h) => h.prop === up).map((h) => h.y)).toEqual([300]);
      expect(hits.every((h) => h.on !== ("wall" as string))).toBe(true);
    });

    it("drops hits nobody takes past the buffer's size", () => {
      const p = setup(level([line(500)]));
      for (let i = 0; i < 20; i++) {
        const id = p.addProp({ kind: "word", x: 30 + i * 45, y: 300, w: 40, h: 16 })!;
        p.throwProp(id, 0, 0);
      }
      run(p, 120);
      expect(p.takeHits()).toHaveLength(16);
      expect(p.takeHits()).toEqual([]);
    });

    it("is deterministic", () => {
      const once = () => {
        const p = setup(level([line(500), line(300, 200, 600)], [{ x: 600, y: 400, w: 80, h: 100, blockId: -1 }]), 3);
        [0, 1, 2].forEach((i) => p.throwProp(p.addProp({ kind: "word", x: 100 + i * 200, y: 100, w: 40, h: 16 })!, 300 - i * 150, -200));
        return JSON.stringify(drain(p, 240));
      };
      expect(once()).toBe(once());
    });
  });
});
