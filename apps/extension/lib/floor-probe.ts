// Read-only presentation query. Level's clipped spans are the source of truth.
import { MAX_SLOPE_DEG } from "@webwiz/content";
import type { Level, PropSurface } from "@webwiz/sim";

/** The steepest surface he stands on, as a gradient (content's one support angle). */
const MAX_SLOPE = Math.tan((MAX_SLOPE_DEG * Math.PI) / 180);

export type FloorContext = {
  grounded?: boolean;
  supportPlatform?: number;
  droppingPlatform?: number | null;
  droppingProp?: number | null;
  passThroughLines?: boolean;
};
const UP = 10;
const DOWN = 120;
const ACROSS = 180;

export const floorProbe = (level: Level, surfaces: readonly PropSurface[], fx: number, fy: number, context: FloorContext = {}) => {
  const y0 = fy - UP;
  const y1 = fy + DOWN;
  const x0 = fx - ACROSS;
  const x1 = fx + ACROSS;
  const edges: (readonly [number, number, number, number])[] = [];
  for (const p of level.platformsIn(x0, y0, x1, y1)) {
    if (p.id === context.droppingPlatform || (context.passThroughLines && p.kind === "line")) continue;
    // A one-way line above the feet isn't a step. Allow interpolation error on the actual support.
    if (p.y < fy - 0.5 && p.id !== context.supportPlatform) continue;
    for (const [a, b] of level.piecesOf(p)) edges.push([a, p.y, b, p.y]);
  }
  for (const b of level.solidsIn(x0, y0, x1, y1)) {
    if (context.grounded === false && b.y < fy - 0.5) continue;
    edges.push([b.x, b.y, b.x + b.w, b.y]);
  }
  for (const s of surfaces) {
    if (s.id === context.droppingProp) continue;
    for (let k = 1; k < s.edge.length; k++) {
      const [ax, ay] = s.edge[k - 1]!;
      const [bx, by] = s.edge[k]!;
      if (bx <= ax || Math.abs((by - ay) / (bx - ax)) > MAX_SLOPE) continue;
      edges.push([ax, ay, bx, by]);
    }
  }
  if (level.height >= y0 && level.height <= y1) edges.push([0, level.height, level.width, level.height]);
  return (dx: number): number | null => {
    const x = fx + dx;
    let best: number | null = null;
    for (const [ax, ay, bx, by] of edges) {
      if (x < ax || x > bx) continue;
      const y = bx > ax ? ay + ((by - ay) * (x - ax)) / (bx - ax) : ay;
      if (context.grounded === false && y < fy - 0.5) continue;
      if (y >= y0 && y <= y1 && (best === null || y < best)) best = y;
    }
    return best === null ? null : best - fy;
  };
};
