// What's under the wizard's drawn feet, for his drawing: lines, box tops and prop edges.
import { describe, expect, it } from "vitest";
import { buildLevel, type PlatformInput, type PropSurface } from "@webwiz/sim";
import { floorProbe } from "../lib/play";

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

  it("is nothing where nothing is near", () => {
    expect(floorProbe(level, [], 800, 500)(0)).toBeNull();
  });
});
