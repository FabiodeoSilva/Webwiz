// What's under the wizard's drawn feet, for his drawing: lines, box tops and prop edges.
import { describe, expect, it } from "vitest";
import { buildLevel, type PlatformInput, type PropSurface } from "@webwiz/sim";
import { floorProbe } from "../lib/floor-probe";

const line = (x0: number, x1: number, y: number): PlatformInput => ({ x0, x1, y, blockId: 1, charStart: 0, charEnd: 1, kind: "line" });
const level = buildLevel({
  // His line at 500, ending at x 300; the line above at 474; the line below at 526.
  platforms: [line(100, 300, 500), line(100, 600, 474), line(100, 600, 526)],
  // A figure a little higher than his line, and a tall box (an infobox) whose top is far above him.
  solids: [{ x: 320, y: 495, w: 60, h: 40, blockId: 2 }, { x: 450, y: 300, w: 40, h: 400, blockId: 3 }],
  width: 1000,
  height: 1000,
  contentEmPx: 16,
});
const tilted: PropSurface = { id: 1, edge: [[400, 500], [440, 490]], dx: 0, dy: 0, vx: 0, vy: 0 };

describe("the floor under his drawn feet", () => {
  const at = floorProbe(level, [tilted], 250, 500);

  it("is his line under his feet, not the line above", () => {
    expect(at(0)).toBe(0);
    expect(at(-40)).toBe(0);
  });

  it("is the next line down past his line's end, and a box's top that's a little higher", () => {
    expect(at(60)).toBe(26); // x 310: off his line, the line below
    expect(at(90)).toBe(-5); // x 340: the figure's top, 5 px above his feet
  });

  it("follows a tilted prop's edge", () => {
    expect(at(170)).toBeCloseTo(-5, 6); // x 420, halfway up its edge
  });

  it("isn't the top of a tall box beside him, far above his feet", () => {
    expect(floorProbe(level, [], 440, 500)(30)).toBe(26); // x 470: the infobox's top is 200 px up; the line below is under it
  });

  it("reads the real hole, not its original line", () => {
    const cut = buildLevel({ platforms: [line(100, 300, 500), line(100, 300, 526)], solids: [], width: 1000, height: 1000, contentEmPx: 16 });
    cut.addHole(1, [{ x: 180, y: 490, w: 40, h: 20 }]);
    expect(floorProbe(cut, [], 200, 500)(0)).toBe(26);
    cut.removeHole(1);
    expect(floorProbe(cut, [], 200, 500)(0)).toBe(0);
  });

  it("includes the document floor and excludes a too-steep or dropped prop", () => {
    const blank = buildLevel({ platforms: [], solids: [], width: 1000, height: 1000, contentEmPx: 16 });
    expect(floorProbe(blank, [], 500, 1000)(0)).toBe(0);
    const steep: PropSurface = { ...tilted, edge: [[490, 520], [510, 480]] };
    expect(floorProbe(blank, [steep], 500, 500)(0)).toBeNull();
    expect(floorProbe(blank, [tilted], 420, 500, { droppingProp: tilted.id })(0)).toBeNull();
  });

  it("does not catch a line overhead, a dropped line or a fast-fall line", () => {
    const close = buildLevel({ platforms: [line(100, 300, 492), line(100, 300, 500), line(100, 300, 526)], solids: [], width: 1000, height: 1000, contentEmPx: 16 });
    expect(floorProbe(close, [], 200, 500)(0)).toBe(0);
    expect(floorProbe(close, [], 200, 500, { droppingPlatform: 1 })(0)).toBe(26);
    expect(floorProbe(close, [], 200, 500, { passThroughLines: true })(0)).toBeNull();
  });

  it("is nothing where nothing is near", () => {
    expect(floorProbe(level, [], 800, 500)(0)).toBeNull();
  });
});
