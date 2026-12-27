import { describe, expect, it } from "vitest";
import { createBoxes } from "../lib/lab-boxes";

const specimens = [
  { name: "lone-a", x: 100, y: 600, w: 60, h: 40 },
  { name: "lone-b", x: 300, y: 600, w: 120, h: 40 },
];
const piece = (obj: string, x: number, y: number, w = 20, h = 30, angle: number | null = 0) => ({ obj, at: { x, y }, angle, size: { w, h } });

describe("the lab's hitboxes (draft 1)", () => {
  it("outlines every specimen while nothing has come off it", () => {
    const boxes = createBoxes(specimens);
    expect(boxes.draw([])).toEqual([
      { x: 100, y: 600, w: 60, h: 40, angle: 0, live: false },
      { x: 300, y: 600, w: 120, h: 40, angle: 0, live: false },
    ]);
  });
  it("a piece that comes off a specimen takes its outline with it: the piece's own box, centred and turned", () => {
    const boxes = createBoxes(specimens);
    expect(boxes.draw([piece("p1", 130, 620, 20, 30, 0.5)])).toEqual([
      { x: 300, y: 600, w: 120, h: 40, angle: 0, live: false },
      { x: 120, y: 605, w: 20, h: 30, angle: 0.5, live: true },
    ]);
    // It flies over the other specimen: that one wasn't disturbed and keeps its outline.
    expect(boxes.draw([piece("p1", 360, 620)]).filter((b) => !b.live)).toEqual([{ x: 300, y: 600, w: 120, h: 40, angle: 0, live: false }]);
    // Gone (healed or taken): the first specimen stays without an outline (its text is the piece's now).
    expect(boxes.draw([]).map((b) => b.x)).toEqual([300]);
  });
  it("draws pieces without a place (dormant records, held) not at all", () => {
    const boxes = createBoxes(specimens);
    expect(boxes.draw([{ obj: "p2", at: null, angle: null, size: { w: 10, h: 10 } }])).toHaveLength(2);
  });
});
