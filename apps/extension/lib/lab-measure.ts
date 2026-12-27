// The lab's grid as a measure (owner, 2026-12-27): the mouse reads a point in the room as metres
// along the floor from the left wall and up from the floor, and a drag reads the distance, run and
// rise between two points. Metres are the ruler's (Jay's scale); px are the page's. Document px in.

/** The grid's step: 20 cm, as drawn. */
export const GRID_M = 0.2;

export type RoomScale = ReturnType<typeof createRoomScale>;
type Point = { x: number; y: number };

export const createRoomScale = (o: { left: number; floor: number; pxPerMetre: number }) => {
  const m = (px: number) => px / o.pxPerMetre;
  const step = GRID_M * o.pxPerMetre;
  /** Rounds away float dust so 1.5 reads 1.5, not 1.4999999. */
  const clean = (v: number) => Math.round(v * 1e6) / 1e6;
  return {
    at: (x: number, y: number) => ({ x: clean(m(x - o.left)), h: clean(m(o.floor - y)), xPx: clean(x - o.left), hPx: clean(o.floor - y) }),
    between: (a: Point, b: Point) => {
      const dx = b.x - a.x, dy = a.y - b.y;
      return { distance: m(Math.hypot(dx, dy)), distancePx: Math.hypot(dx, dy), run: m(dx), rise: m(dy) };
    },
    /** The nearest crossing of the grid's 20 cm lines, counted from the left wall and the floor. */
    snap: (p: Point): Point => ({ x: o.left + Math.round((p.x - o.left) / step) * step, y: o.floor - Math.round((o.floor - p.y) / step) * step }),
    metres: (v: number) => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2),
    px: (v: number) => String(Math.round(v)),
  };
};
