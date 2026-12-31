// A2 (decision record, finding 2): what the cap's healing asks the engine. "Supports
// another" comes from the contact graph (a contact normal pointing up into the other
// body), never box overlap; hole clearance uses each body's fixture bounds.
import { describe, expect, it } from "vitest";
import type { PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, type PlatformInput } from "../src/level.js";
import { createPhysics } from "../src/physics.js";

const PROP_PHYSICS: PropPhysics = {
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
const line = (y: number): PlatformInput => ({ x0: 0, x1: 1000, y, blockId: 0, charStart: 0, charEnd: 10, kind: "line" });
/** A new prop starts held (kinematic): let it go, as a drop. */
const drop = (p: ReturnType<typeof setup>, at: { kind: "crate" | "word"; x: number; y: number; w: number; h: number }) => {
  const id = p.addProp(at)!;
  p.throwProp(id, 0, 0);
  return id;
};
const setup = () =>
  createPhysics({ level: buildLevel({ platforms: [line(500)], solids: [], width: 1000, height: 2000, contentEmPx: 14 }), physics: PROP_PHYSICS, gravityPx: 2200, rng: seededRng(1) });

describe("A2: support from the contact graph", () => {
  it("a prop resting on another: the lower one supports the upper one", () => {
    const p = setup();
    const low = drop(p, { kind: "crate", x: 500, y: 480, w: 60, h: 40 });
    const high = drop(p, { kind: "word", x: 500, y: 440, w: 40, h: 16 });
    for (let i = 0; i < 240; i++) p.step();
    expect(p.supports()).toContainEqual([low, high]);
    expect(p.supports()).not.toContainEqual([high, low]);
  });

  it("side by side, touching, neither supports the other", () => {
    const p = setup();
    const a = drop(p, { kind: "crate", x: 470, y: 480, w: 40, h: 40 });
    const b = drop(p, { kind: "crate", x: 510, y: 480, w: 40, h: 40 });
    for (let i = 0; i < 240; i++) p.step();
    const pairs = p.supports().map((s) => s.join());
    expect(pairs).not.toContain([a, b].join());
    expect(pairs).not.toContain([b, a].join());
  });

  it("boxes overlapping without contact support nothing (no box test)", () => {
    const p = setup();
    drop(p, { kind: "crate", x: 200, y: 480, w: 60, h: 40 });
    drop(p, { kind: "crate", x: 700, y: 480, w: 60, h: 40 });
    for (let i = 0; i < 240; i++) p.step();
    expect(p.supports()).toEqual([]);
  });
});

describe("A2: fixture bounds", () => {
  it("are the fixtures' box in page px, turned with the body", () => {
    const p = setup();
    const id = p.addProp({ kind: "word", x: 300, y: 200, w: 40, h: 16 })!;
    const b = p.bounds(id);
    expect(b.x).toBeCloseTo(280, 1);
    expect(b.y).toBeCloseTo(192, 1);
    expect(b.w).toBeCloseTo(40, 1);
    expect(b.h).toBeCloseTo(16, 1);
    p.placeProp(id, 300, 200, Math.PI / 2);
    const t = p.bounds(id);
    expect(t.w).toBeCloseTo(16, 1);
    expect(t.h).toBeCloseTo(40, 1);
  });
});
