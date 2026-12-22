// One geometry query (P2 A3). The host asks "what is here?" in one place, and nothing
// in it scans every block, hole or body:
// - static: the level's grid (platforms, solids) and the reading's block extents, both
//   built once per layout epoch;
// - the hole overlay: a grid of the open holes' rectangles, rebuilt when a hole opens,
//   heals or moves;
// - moving bodies: Planck's broadphase (the physics' `bodiesIn`).
// The grab outline, `holes.blocked`, targeting and the live zone all ask through it.
import type { PageBox } from "@webwiz/render";
import type { Level, Physics, Platform, Solid } from "@webwiz/sim";

/** Grid cells of this many document px (the level's own cell size, Section 5.5). */
export const GRID_PX = 256;

type Rect = { x: number; y: number; w: number; h: number };

/** A uniform grid of rectangles by id: each query reads only the cells it covers. */
export type BoxGrid = {
  /** Ids with a rectangle holding the point (edges included). */
  at(x: number, y: number): number[];
  /** Ids with a rectangle meeting the box (edges included). */
  meeting(box: PageBox): number[];
};

export const boxGrid = (items: Iterable<readonly [number, readonly Rect[]]>): BoxGrid => {
  const cells = new Map<string, { id: number; r: Rect }[]>();
  const cell = (v: number) => Math.floor(v / GRID_PX);
  for (const [id, rects] of items) {
    for (const r of rects) {
      for (let cy = cell(r.y); cy <= cell(r.y + r.h); cy++) {
        for (let cx = cell(r.x); cx <= cell(r.x + r.w); cx++) {
          const k = `${cx},${cy}`;
          const list = cells.get(k);
          if (list) list.push({ id, r });
          else cells.set(k, [{ id, r }]);
        }
      }
    }
  }
  return {
    at(x, y) {
      const out = new Set<number>();
      for (const { id, r } of cells.get(`${cell(x)},${cell(y)}`) ?? []) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) out.add(id);
      return [...out];
    },
    meeting(b) {
      const out = new Set<number>();
      for (let cy = cell(b.y); cy <= cell(b.y + b.h); cy++) {
        for (let cx = cell(b.x); cx <= cell(b.x + b.w); cx++) {
          for (const { id, r } of cells.get(`${cx},${cy}`) ?? []) if (r.x <= b.x + b.w && b.x <= r.x + r.w && r.y <= b.y + b.h && b.y <= r.y + r.h) out.add(id);
        }
      }
      return [...out];
    },
  };
};

type Box = { x: number; y: number; w: number; h: number };

/** The one query the host asks (P2 A3). */
export type GeometryQuery = {
  /** Static, this epoch: the level's platforms and solids meeting a box (the level's grid). */
  platformsIn(box: Box): Platform[];
  solidsIn(box: Box): Solid[];
  /** The hole overlay: whether a point is in an open hole (paint aside), and the holes meeting a box. */
  holeAt(x: number, y: number): boolean;
  holesMeeting(box: Box): number[];
  /** Moving bodies (the broadphase): the physics ids whose bounds meet a box, in id order. */
  bodiesIn(box: Box): number[];
  /**
   * Whether anything is in a hole: a body other than `except`'s (by the broadphase,
   * measured by its fixtures' bounds), or one of `also` (the wizard).
   */
  holeBlocked(hole: number, o: { except: ReadonlySet<number>; also: readonly Box[] }): boolean;
};

export type GeometrySources = {
  level: () => Level | null;
  holes: { at(x: number, y: number): number[]; meeting(box: Box): number[]; box(id: number): Box | null; blocked(id: number, boxes: readonly Box[]): boolean };
  physics: () => Pick<Physics, "bodiesIn" | "bounds"> | null;
};

export const createGeometry = (o: GeometrySources): GeometryQuery => {
  const q: GeometryQuery = {
    platformsIn: (b) => o.level()?.platformsIn(b.x, b.y, b.x + b.w, b.y + b.h) ?? [],
    solidsIn: (b) => o.level()?.solidsIn(b.x, b.y, b.x + b.w, b.y + b.h) ?? [],
    holeAt: (x, y) => o.holes.at(x, y).length > 0,
    holesMeeting: (b) => o.holes.meeting(b),
    bodiesIn: (b) => o.physics()?.bodiesIn(b) ?? [],
    holeBlocked(hole, { except, also }) {
      const box = o.holes.box(hole);
      if (!box) return false;
      const physics = o.physics();
      const bodies = physics ? physics.bodiesIn(box).filter((id) => !except.has(id)).map((id) => physics.bounds(id)) : [];
      return o.holes.blocked(hole, [...also, ...bodies]);
    },
  };
  return q;
};
