// Ghost runs in the game (S12): positions from the level, and back on another layout.
import type { BlockRef } from "@webwiz/protocol";
import { buildLevel, type PlatformInput, type Wizard } from "@webwiz/sim";
import { describe, expect, it } from "vitest";
import { feetOf, flightAt, ghostPosOf, pointOfAnchor, type BlockLookup } from "../lib/ghost";

const ref = (id: number): BlockRef => ({ fp: 1000 + id, occ: 0, sec: 1, ord: id, quote: `block ${id}` });
const blocks: BlockLookup = {
  refOf: (id) => (id >= 0 && id < 10 ? ref(id) : null),
  idOf: (r) => (r.fp >= 1000 && r.fp < 1010 ? r.fp - 1000 : null),
};

/** Block 0 has 120 characters, wrapped at `perLine` characters of 8 px, lines 20 px apart from y = 100. */
const layout = (perLine: number) => {
  const platforms: PlatformInput[] = [];
  for (let start = 0, line = 0; start < 120; start += perLine, line++) {
    const end = Math.min(120, start + perLine);
    platforms.push({ x0: 10, x1: 10 + (end - start) * 8, y: 100 + line * 20, blockId: 0, charStart: start, charEnd: end, kind: "line" });
  }
  platforms.push({ x0: 0, x1: 2000, y: 5000, blockId: -1, charStart: 0, charEnd: 0, kind: "rule" });
  return buildLevel({ platforms, solids: [], width: 2000, height: 6000, contentEmPx: 16 });
};

const wizard = (over: Partial<Wizard>): Wizard =>
  ({ x: 0, y: 0, w: 18, h: 44, vx: 0, vy: 0, facing: 1, onGround: false, ground: null, coyote: 0, jumpBuffer: 0, runHeld: 0, airJumpsLeft: 0, droppingThrough: null, droppingProp: null, wall: 0, wallSide: 1, wallCoyote: 0, wallLock: 0, anchor: null, ...over }) as Wizard;

const noFallback = () => null;

describe("positions from the level (S12)", () => {
  it("on a line: the sim's ground anchor, the same character on another layout", () => {
    const wide = layout(60);
    const w = wizard({ x: 10 + 45 * 8 - 9, y: 100 - 44, onGround: true, ground: { kind: "platform", id: 0 }, anchor: { blockId: 0, charOffset: 45 }, facing: -1 });
    const pos = ghostPosOf(w, wide, blocks)!;
    expect(pos).toEqual({ mode: "ground", at: { kind: "text", block: ref(0), offset: 45 }, facing: -1 });
    expect(feetOf(pos, wide, blocks, noFallback)).toEqual({ x: 10 + 45 * 8, y: 100 });
    // Narrow: character 45 is on the third line of 20 (a hop at the line break).
    expect(feetOf(pos, layout(20), blocks, noFallback)).toEqual({ x: 10 + 5 * 8, y: 140 });
  });

  it("a character at a line break is the start of the next line", () => {
    expect(pointOfAnchor(layout(20), blocks, { kind: "text", block: ref(0), offset: 40 })).toEqual({ x: 10, y: 140 });
    expect(pointOfAnchor(layout(20), blocks, { kind: "text", block: ref(0), offset: 120 })).toEqual({ x: 170, y: 200 });
    expect(pointOfAnchor(layout(20), blocks, { kind: "text", block: ref(5), offset: 1 })).toBeNull();
    expect(pointOfAnchor(layout(20), blocks, { kind: "box", block: ref(0), u: 0, v: 0 })).toBeNull();
  });

  it("in the air: em from the nearest line's character, and speed capped", () => {
    const level = layout(60);
    const w = wizard({ x: 10 + 30 * 8 - 9, y: 100 - 44 - 32, vx: 160, vy: -20000 });
    const pos = ghostPosOf(w, level, blocks)!;
    expect(pos).toMatchObject({ mode: "air", ref: { kind: "text", offset: 30 }, dx: 0, dy: -2, vx: 10, vy: -511 });
    expect(feetOf(pos, level, blocks, noFallback)).toEqual({ x: 250, y: 68 });
    expect(feetOf(pos, layout(20), blocks, noFallback)).toEqual({ x: 10 + 10 * 8, y: 120 - 32 }); // over the same word
  });

  it("nowhere near the article's lines: no position (the recorder repeats the last one)", () => {
    expect(ghostPosOf(wizard({ x: 100, y: 4900 }), layout(60), blocks)).toBeNull(); // 64 em below, over the rule only
  });

  it("an anchor the level can't place falls back to the page's reading", () => {
    const pos = { mode: "ground" as const, at: { kind: "box" as const, block: ref(0), u: 0.5, v: 0 }, facing: 1 as const };
    expect(feetOf(pos, layout(60), blocks, () => ({ x: 7, y: 8 }))).toEqual({ x: 7, y: 8 });
  });
});

describe("a throw replayed along its keyframes (ADR-002)", () => {
  const f = { start: 1000, points: [{ x: 0, y: 100 }, { x: 100, y: 100 }, { x: 150, y: 120 }], times: [0, 500, 800] };

  it("passes each keyframe at its time, arcing up between them under gravity", () => {
    expect(flightAt(f, 1000, 1000)).toEqual({ x: 0, y: 100 });
    expect(flightAt(f, 1250, 1000)).toEqual({ x: 50, y: 100 - 31.25 }); // ½·g·t·(t−T): ½·1000·0.25·(−0.25)
    expect(flightAt(f, 1500, 1000)).toEqual({ x: 100, y: 100 });
    expect(flightAt(f, 1800, 1000)).toEqual({ x: 150, y: 120 });
    expect(flightAt(f, 9000, 1000)).toEqual({ x: 150, y: 120 });
  });
});
