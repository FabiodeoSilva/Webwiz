// P2 A3, one geometry query: the moving bodies' part. `bodiesIn` asks Planck's broadphase,
// and answers what a look at every body's bounds would.
import { describe, expect, it } from "vitest";
import { seededRng } from "@webwiz/protocol";
import type { PropPhysics } from "@webwiz/content";
import { createPhysics } from "../src/index.js";
import { TUNING, level } from "./support/movement.js";

const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 0, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };

describe("bodiesIn: the broadphase's part of the geometry query", () => {
  it("returns, in id order, exactly the props whose bounds meet the box", () => {
    const lv = level({ width: 3000, height: 2000 });
    const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: TUNING.gravity, rng: seededRng(3) });
    const rng = seededRng(11);
    const ids: number[] = [];
    for (let i = 0; i < 60; i++) {
      const w = 20 + rng() * 120, h = 14 + rng() * 60;
      const x = 100 + rng() * 2700, y = 100 + rng() * 1700;
      const id = physics.addProp({ kind: "word", x, y, w, h });
      if (id === null) throw new Error("no prop");
      physics.throwProp(id, (rng() - 0.5) * 600, (rng() - 0.5) * 600);
      ids.push(id);
    }
    for (let i = 0; i < 20; i++) physics.step(); // moving, some tilted
    const meets = (a: { x: number; y: number; w: number; h: number }, b: typeof a) => a.x <= b.x + b.w && b.x <= a.x + a.w && a.y <= b.y + b.h && b.y <= a.y + a.h;
    let hits = 0;
    for (let q = 0; q < 200; q++) {
      const box = { x: rng() * 2900, y: rng() * 1900, w: rng() * 400, h: rng() * 300 };
      const expected = ids.filter((id) => meets(physics.bounds(id), box)).sort((a, b) => a - b);
      expect(physics.bodiesIn(box)).toEqual(expected);
      hits += expected.length;
    }
    expect(hits).toBeGreaterThan(50); // the boxes do meet props
  });
});
