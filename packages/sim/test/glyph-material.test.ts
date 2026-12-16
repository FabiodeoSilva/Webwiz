import { describe, expect, it } from "vitest";
import { seededRng } from "@webwiz/protocol";
import { createPhysics, type PieceBreak } from "../src/index.js";
import { TUNING, level } from "./support/movement.js";
import { PIECES, PROPS } from "./support/piece-tuning.js";

const make = () => {
  const lv = level({ width: 1000, height: 1000 });
  const physics = createPhysics({ level: lv, physics: PROPS, gravityPx: TUNING.gravity, rng: seededRng(1), pieces: PIECES });
  const ids = Array.from({ length: 5 }, (_, i) => physics.addPiece({
    x: 240 + i * 11, y: 300, w: 10, h: 18, area: 70, grain: "glyph",
  })!);
  for (let i = 1; i < ids.length; i++) physics.weldPieces(ids[i - 1]!, ids[i]!, i === 4 ? "neighbour" : "glyph");
  const detached = new Map<number, number>();
  const breaks: PieceBreak[] = [];
  const tick = () => {
    physics.step();
    for (const b of physics.takeBreaks()) {
      breaks.push(b);
      if (b.kind === "page") {
        const p = physics.detachPiece(b.piece.id, b.piece);
        if (p !== null) {
          expect(detached.has(b.piece.id)).toBe(false);
          detached.set(b.piece.id, p);
        } else physics.cancelBreak(b.piece.id);
      }
    }
  };
  return { physics, ids, detached, breaks, tick };
};

describe("P2 grapheme material", () => {
  it("survives idle gravity, then one edge strike produces independent source bodies and solver-driven bond failure", () => {
    const s = make();
    for (let i = 0; i < 120; i++) s.tick();
    expect(s.breaks).toEqual([]);
    expect(s.physics.pieceCount()).toEqual({ pieces: 5, welds: 4 });
    expect(s.physics.strike({ x: 240, y: 300 }, { x: 512, y: 100 })).toBe(s.ids[0]);
    for (let i = 0; i < 120; i++) s.tick();
    expect(s.detached.size).toBeGreaterThan(0);
    // The freed end tears away after the initial page weld failure; other
    // letters are visibly tilted and held by the remaining real joints.
    expect(s.breaks.some(b => b.kind === "neighbour" && b.a === s.ids[0])).toBe(true);
    expect(s.detached.size).toBeGreaterThan(1);
    expect(s.physics.prop(s.detached.get(s.ids[0]!)!).y).toBeGreaterThan(500);
    expect(s.physics.suspended(s.detached.get(s.ids[0]!)!)).toBe(false);
    const hanging = s.physics.props().filter(p => s.physics.suspended(p.id));
    expect(hanging.length).toBeGreaterThan(0);
    expect(hanging.some(p => Math.abs(p.angle) > 0.2)).toBe(true);
    // Pull the hanging end away, as E does in the game: no scripted severing.
    const end = hanging.sort((a, b) => b.y - a.y)[0]!;
    const cuts = s.breaks.filter(b => b.kind === "neighbour").length;
    for (let i = 0; i < 60; i++) {
      s.physics.carry(end.id, end.x - i * 4, end.y + i * 3);
      s.tick();
    }
    expect(s.breaks.filter(b => b.kind === "neighbour").length).toBeGreaterThan(cuts);
    expect(s.physics.suspended(end.id)).toBe(false);
    expect(s.physics.props()).toHaveLength(s.detached.size);
    expect(s.physics.pieces().length + s.detached.size).toBe(5);
    for (const prop of s.physics.props()) {
      expect(Number.isFinite(prop.angle)).toBe(true);
      expect(Number.isFinite(prop.x)).toBe(true);
    }
  });

  it("replays the same edge fracture identically", () => {
    const run = () => {
      const s = make();
      s.physics.strike({ x: 240, y: 300 }, { x: 512, y: 100 });
      for (let i = 0; i < 120; i++) s.tick();
      return [s.breaks, s.physics.props()];
    };
    expect(run()).toEqual(run());
  });
});
