import { describe, expect, it } from "vitest";
import { seededRng } from "@webwiz/protocol";
import { createPhysics } from "../src/index.js";
import { TUNING, level } from "./support/movement.js";
import { PIECES, PROPS } from "./support/piece-tuning.js";

describe("physical rules", () => {
  it("equal strikes snap a 1px rule before a 4px rule, with no idle breakage", () => {
    const run = (h: number) => {
      const physics = createPhysics({ level: level({ width: 1000, height: 1000 }), physics: PROPS, gravityPx: TUNING.gravity, rng: seededRng(1), pieces: PIECES });
      const ids = Array.from({ length: 5 }, (_, i) => physics.addPiece({ x: 200 + i * 24, y: 300, w: 24, h, area: 24 * h, grain: "strip", surface: 1 })!);
      ids.slice(1).forEach((id, i) => physics.weldPieces(ids[i]!, id, "strip"));
      for (let i = 0; i < 60; i++) physics.step();
      expect(physics.takeBreaks()).toEqual([]);
      expect(physics.pieceCount()).toEqual({ pieces: 5, welds: 4 });
      physics.strike({ x: 200, y: 304 }, { x: 0, y: 512 }, 0, { platform: 1 });
      const broken = new Set<number>();
      let severed = 0;
      for (let i = 0; i < 90; i++) {
        physics.step();
        for (const b of physics.takeBreaks()) {
          if (b.kind === "neighbour") severed++;
          if (b.kind === "page") {
            const prop = physics.detachPiece(b.piece.id, b.piece);
            expect(prop).not.toBeNull();
            expect(broken.has(b.piece.id)).toBe(false);
            broken.add(b.piece.id);
          }
        }
      }
      expect(physics.props().length + physics.pieces().length).toBe(5);
      return { broken: broken.size, severed, props: physics.props(), welds: physics.pieceCount().welds };
    };
    const thin = run(1), thick = run(4);
    expect(thin.broken).toBeGreaterThan(thick.broken);
    expect(thin.severed).toBeGreaterThan(0);
    expect(thin.welds).toBeLessThan(thick.welds);
    expect(thin.props.some(p => Math.abs(p.angle) > 0.1)).toBe(true);
  });
});
