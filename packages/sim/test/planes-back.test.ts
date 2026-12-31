// ADR-031, PL6: a loose piece that falls through a hole it fits goes to Back, behind the page,
// and rests in its block's pocket on other Back matter; one too big rests on the hole's edge in Play.
import { describe, expect, it } from "vitest";
import { seededRng } from "@webwiz/protocol";
import type { PropPhysics } from "@webwiz/content";
import { FIXED_DT, createPhysics } from "../src/index.js";
import { TUNING, level } from "./support/movement.js";

const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 0, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const steps = (s: number) => Math.round(s / FIXED_DT);
/** A three-line paragraph (block 0), 20 px apart, with a 60 px hole in its first line. */
const LINES = [1000, 1020, 1040];
const HOLE = { x: 500, y: 996, w: 60, h: 18 };
const POCKET_FLOOR = 1060; // the last line plus the paragraph's line spacing

const paragraph = () => {
  const lv = level({ height: 3000, platforms: LINES.map((y, i) => ({ x0: 200, x1: 900, y, blockId: 0, charStart: i * 50, charEnd: i * 50 + 49, kind: "line" as const })) });
  lv.addHole(1, [HOLE]);
  const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: TUNING.gravity, rng: seededRng(7) });
  const drop = (w: number, x = HOLE.x + HOLE.w / 2, y = 960) => {
    const id = physics.addProp({ kind: "word", x, y, w, h: 15 })!;
    physics.placeProp(id, x, y);
    return id;
  };
  const prop = (id: number) => physics.props().find((p) => p.id === id)!;
  return { lv, physics, drop, prop };
};

describe("ADR-031: Back, behind the page", () => {
  it("PL6: a word that fits falls through the hole to Back and rests in its block's pocket, the next on it; one too big rests on the hole's edge in Play", () => {
    const s = paragraph();
    // Too big for the hole: it rests on the hole's edges, in Play (and the lines near the hole are bodies now).
    const big = s.drop(80);
    for (let i = 0; i < steps(2); i++) s.physics.step();
    const c = s.prop(big);
    expect(c.plane).toBe("play");
    expect(c.y + c.h / 2, "on the hole's edge").toBeCloseTo(LINES[0]!, 0);
    s.physics.placeProp(big, 300, 960); // out of the way, on the line beside the hole
    for (let i = 0; i < steps(1); i++) s.physics.step();
    const first = s.drop(40);
    for (let i = 0; i < steps(2); i++) {
      s.physics.step();
      expect(s.physics.planeViolations()).toEqual([]);
      expect(s.physics.crossPlaneContacts()).toEqual([]);
    }
    const a = s.prop(first);
    expect(a.plane, "through the hole: behind the page").toBe("back");
    expect(a.y + a.h / 2, "on its pocket's floor, behind the lines below the hole").toBeCloseTo(POCKET_FLOOR, 0);
    expect(a.sleeping).toBe(true);
    // A second one rests on the first: Back matter meets Back matter.
    const second = s.drop(40);
    for (let i = 0; i < steps(2); i++) s.physics.step();
    const b = s.prop(second);
    expect(b.plane).toBe("back");
    expect(Math.abs(b.y + b.h / 2 - (POCKET_FLOOR - 15)), "on the first (within the solver's two polygon skins)").toBeLessThan(1.5);
    expect(s.prop(big).plane).toBe("play");
    expect(s.physics.planeViolations()).toEqual([]);
  });

  it("PL6: a word that misses the hole lands on the line in Play, and a word dropped through a hole-free line stays in Play", () => {
    const s = paragraph();
    const beside = s.drop(40, 300);
    for (let i = 0; i < steps(2); i++) s.physics.step();
    expect(s.prop(beside).plane).toBe("play");
    expect(s.prop(beside).y + 7.5).toBeCloseTo(LINES[0]!, 0);
    // Half off the end of the holed line: it tips off the end and falls past the line, outside its hole: still Play.
    const off = s.drop(40, 905);
    for (let i = 0; i < steps(2); i++) s.physics.step();
    expect(s.prop(off).y, "fell past the line's end").toBeGreaterThan(LINES[2]!);
    expect(s.prop(off).plane, "not through a hole").toBe("play");
  });
});
