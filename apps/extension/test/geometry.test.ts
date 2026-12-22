// P2 A3, one geometry query: the hole overlay's grid, and the ghost's nearest line from the
// level's grid, each against a look at everything.
import type { BlockRef } from "@webwiz/protocol";
import { buildLevel, type PlatformInput } from "@webwiz/sim";
import { seededRng } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { boxGrid } from "../lib/geometry";
import { anchorNear, type BlockLookup } from "../lib/ghost";

type R = { x: number; y: number; w: number; h: number };

describe("the box grid (the hole overlay)", () => {
  it("answers at() and meeting() as a look at every rectangle would, edges included", () => {
    const rng = seededRng(5);
    const items: [number, R[]][] = Array.from({ length: 120 }, (_, id) => [id, Array.from({ length: 1 + Math.floor(rng() * 3) }, () => ({ x: rng() * 3000, y: rng() * 5000, w: rng() * 400, h: 2 + rng() * 60 }))]);
    const grid = boxGrid(items);
    const holds = (r: R, x: number, y: number) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
    const meets = (r: R, b: R) => r.x <= b.x + b.w && b.x <= r.x + r.w && r.y <= b.y + b.h && b.y <= r.y + r.h;
    let hits = 0;
    for (let q = 0; q < 500; q++) {
      const x = rng() * 3200, y = rng() * 5200;
      const at = items.filter(([, rs]) => rs.some((r) => holds(r, x, y))).map(([id]) => id);
      expect(grid.at(x, y).sort((a, b) => a - b)).toEqual(at);
      const b = { x, y, w: rng() * 300, h: rng() * 300 };
      const meeting = items.filter(([, rs]) => rs.some((r) => meets(r, b))).map(([id]) => id);
      expect(grid.meeting(b).sort((a, c) => a - c)).toEqual(meeting);
      hits += meeting.length;
    }
    expect(hits).toBeGreaterThan(100);
    // A rectangle's corner, exactly on a cell edge.
    const edge = boxGrid([[7, [{ x: 0, y: 0, w: 256, h: 256 }]]]);
    expect(edge.at(256, 256)).toEqual([7]);
    expect(edge.meeting({ x: 256, y: 0, w: 10, h: 10 })).toEqual([7]);
  });
});

describe("the ghost's nearest line, from the level's grid", () => {
  it("finds the line a look at every line finds, the first in the level at a tie, near and far from the page", () => {
    const rng = seededRng(9);
    const platforms: PlatformInput[] = Array.from({ length: 300 }, (_, i) => {
      const x0 = rng() * 1500, y = Math.round(rng() * 60) * 100; // shared heights: ties
      return { x0, x1: x0 + 40 + rng() * 500, y, blockId: i, charStart: 0, charEnd: 20, kind: "line" };
    });
    const level = buildLevel({ platforms, solids: [], width: 2000, height: 6000, contentEmPx: 16 });
    const blocks: BlockLookup = { refOf: (id) => ({ v: 1, id } as unknown as BlockRef), idOf: () => null, elementOf: () => null, idOfElement: () => null };
    const brute = (x: number, y: number) => {
      let best: { p: PlatformInput; d: number } | null = null;
      for (const p of level.platforms) {
        const dx = Math.min(p.x1, Math.max(p.x0, x)) - x, dy = p.y - y, d = dx * dx + dy * dy;
        if (!best || d < best.d) best = { p, d };
      }
      return best!.p.blockId;
    };
    const blockOf = (a: ReturnType<typeof anchorNear>) => (a && a.kind === "text" ? (a.block as unknown as { id: number }).id : null);
    for (let q = 0; q < 400; q++) {
      const x = -3000 + rng() * 8000, y = -4000 + rng() * 14000; // on the page and well off it
      expect(blockOf(anchorNear(level, blocks, x, y))).toBe(brute(x, y));
    }
    expect(anchorNear(buildLevel({ platforms: [], solids: [], width: 2000, height: 6000, contentEmPx: 16 }), blocks, 10, 10)).toBeNull();
  });
});
