// ADR-027, decisions 1 and 4: the contextual ledge hint and the catch are the same
// function. Every ledge he catches was in the hint the step before; every ledge the
// hint shows, he catches if he keeps doing what he's doing (and passes the others).
import { describe, expect, it } from "vitest";
import { FIXED_DT, createWorld, ledgeCandidates, ledgesAhead, step, type Command, type LedgeHit, type PlatformInput, type SolidInput } from "../src/index.js";
import { TUNING, level, run, until } from "./support/movement.js";

const line = (x0: number, x1: number, y: number, blockId = 0): PlatformInput => ({ x0, x1, y, blockId, charStart: 0, charEnd: 10, kind: "line" });
const box = (x: number, y: number, w: number, h: number, extra: Partial<SolidInput> = {}): SolidInput => ({ x, y, w, h, blockId: -1, ...extra });
const FLOOR = line(0, 2000, 2000);
const HORIZON = 0.5;
const key = (h: LedgeHit) => `${h.surface.kind}:${h.surface.id}:${h.side}:${h.x}:${h.y}`;

describe("the hint (ADR-027, section 4)", () => {
  it("falling beside a box's corner shows it before he catches it; standing, nothing", () => {
    const world = createWorld(level({ platforms: [FLOOR], solids: [box(500, 1000, 200, 100)] }), TUNING, { x: 482, y: 800 });
    step(world, [], FIXED_DT);
    const { ahead } = ledgesAhead(world, HORIZON, FIXED_DT);
    expect(ahead.map((h) => [h.x, h.y, h.side])).toEqual([[500, 1000, 1]]);
    until(world, () => world.wizard.contact.kind === "ledge", 1);
    expect(world.wizard.contact.kind).toBe("ledge");
    expect(ledgesAhead(world, HORIZON, FIXED_DT).ahead).toEqual([]); // hanging: no hint
    const standing = createWorld(level({ platforms: [FLOOR], solids: [box(500, 1000, 200, 100)] }), TUNING, { x: 100, y: 2000 - 44 });
    run(standing, 0.1);
    expect(ledgesAhead(standing, HORIZON, FIXED_DT).ahead).toEqual([]);
  });

  it("shows at most four, nearest in time first", () => {
    // A column of corners one above another, each 60 px apart, his side by all of them.
    const solids = Array.from({ length: 8 }, (_, i) => box(500, 600 + i * 60, 30, 10));
    const world = createWorld(level({ platforms: [FLOOR], solids }), { ...TUNING, gravity: 4000, maxFallSpeed: 2000 }, { x: 482, y: 400 });
    run(world, 0.1, [{ t: "crouch", down: true }]); // down held: he skips ledges, so the hint runs past several
    step(world, [{ t: "crouch", down: false }], FIXED_DT);
    const { ahead } = ledgesAhead(world, HORIZON, FIXED_DT);
    expect(ahead.length).toBeLessThanOrEqual(4);
    expect(ahead.map((h) => h.in)).toEqual([...ahead.map((h) => h.in)].sort((a, b) => a - b));
  });
});

/** mulberry32 */
const rng = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe("consistency (ADR-027, decision 1): the catch and the hint agree, both ways", () => {
  it("over 500 seeded scenes: every catch was hinted; every hinted ledge is caught when chosen", () => {
    let catches = 0;
    let hinted = 0;
    for (let seed = 1; seed <= 500; seed++) {
      const r = rng(seed);
      const platforms: PlatformInput[] = [FLOOR];
      const solids: SolidInput[] = [];
      for (let i = 0; i < 14; i++) {
        const x = Math.floor(r() * 700);
        const y = 1300 + Math.floor(r() * 650);
        if (r() < 0.5) platforms.push(line(x, x + 30 + Math.floor(r() * 250), y, i + 1));
        else solids.push(box(x, y, 10 + Math.floor(r() * 150), 5 + Math.floor(r() * 60)));
      }
      const world = createWorld(level({ platforms, solids, width: 800, height: 2000 }), { ...TUNING, airJumps: 1 }, { x: 20 + r() * 700, y: 1100 });
      for (let i = 0; i < 300; i++) {
        const commands: Command[] = [];
        if (r() < 0.04) commands.push({ t: "move", x: ([-1, 0, 1] as const)[Math.floor(r() * 3)] as -1 | 0 | 1 });
        if (r() < 0.03) commands.push({ t: "jump", down: r() < 0.5 });
        const before = commands.length === 0 ? ledgesAhead(world, HORIZON, FIXED_DT, undefined, Number.POSITIVE_INFINITY).ahead : null;
        const was = world.wizard.contact.kind;
        step(world, commands, FIXED_DT);
        const c = world.wizard.contact;
        if (before && was === "air" && c.kind === "ledge") {
          catches++;
          expect(before.map(key), `seed ${seed}, step ${i}`).toContain(`${c.surface.kind}:${c.surface.id}:${c.side}:${c.corner.x}:${c.corner.y}`);
        }
        if (c.kind === "air" && i % 10 === 0) {
          for (const h of ledgesAhead(world, HORIZON, FIXED_DT).ahead) {
            hinted++;
            const { caught } = ledgesAhead(world, HORIZON, FIXED_DT, (q) => key(q) === key(h));
            expect(caught && key(caught), `seed ${seed}, step ${i}`).toBe(key(h));
            expect(ledgeCandidates(world, h.x, h.y, h.x, h.y).some((q) => key(q) === key(h) && q.why === null)).toBe(true);
          }
        }
      }
    }
    expect(catches).toBeGreaterThan(50);
    expect(hinted).toBeGreaterThan(200);
  }, 120_000);
});

describe("why an end isn't a ledge (ADR-027, section 3; the inspector shows it)", () => {
  const whyAt = (input: Parameters<typeof level>[0], x: number, y: number) => {
    const world = createWorld(level(input), TUNING, { x: 0, y: 0 });
    return ledgeCandidates(world, x, y, x, y).map((c) => c.why);
  };
  it("a corner: a ledge; transformed: solid but no ledge; under a cover: none; flush against another box: no room to hang", () => {
    expect(whyAt({ solids: [box(500, 1000, 200, 100)] }, 500, 1000)).toEqual([null]);
    expect(whyAt({ solids: [box(500, 1000, 200, 100, { transformed: true })] }, 500, 1000)).toEqual(["transformed"]);
    expect(whyAt({ solids: [box(500, 1000, 200, 100)], covers: [{ x: 400, y: 950, w: 200, h: 60 }] }, 500, 1000)).toEqual(["covered"]);
    expect(whyAt({ solids: [box(500, 1000, 200, 100), box(400, 1000, 100, 100)] }, 500, 1000)).toEqual(["hang", "hang"]);
  });
  it("a line's end against a box (an inline image): no room to hang; a hole narrower than him: narrow; a wide hole's cut ends: ledges", () => {
    expect(whyAt({ platforms: [line(300, 500, 1000)], solids: [box(500, 990, 20, 30)] }, 500, 1000)).toEqual(["hang"]);
    const holed = (gap: number) => {
      const l = level({ platforms: [line(300, 700, 1000)] });
      l.addHole(1, [{ x: 450, y: 990, w: gap, h: 12 }]);
      const world = createWorld(l, TUNING, { x: 0, y: 0 });
      return ledgeCandidates(world, 449, 999, 451 + gap, 1001).map((c) => [c.x, c.why]);
    };
    expect(holed(10)).toEqual([[450, "narrow"], [460, "narrow"]]);
    expect(holed(40)).toEqual([[450, null], [490, null]]);
  });
});
