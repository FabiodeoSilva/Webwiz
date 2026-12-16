// B2-06: a ledge climb is instant in the sim (input is never delayed); drawn, the
// wizard eases from where he hung to where he stands over CLIMB_MS. Pure: no DOM.

/** How long the drawn climb takes, ms. */
export const CLIMB_MS = 300;

export type Climb = { dx: number; dy: number; start: number };

/** A climb from the hang (`from`) to the standing position (`to`), starting at `now`. */
export const startClimb = (from: { x: number; y: number }, to: { x: number; y: number }, now: number): Climb => ({ dx: from.x - to.x, dy: from.y - to.y, start: now });

/** The drawn offset from the sim's position at `now`: the whole gap at the start, none at CLIMB_MS and after. */
export const climbOffset = (c: Climb | null, now: number): { x: number; y: number } => {
  if (!c) return { x: 0, y: 0 };
  const k = Math.min(1, Math.max(0, (now - c.start) / CLIMB_MS));
  const left = 1 - k * k * (3 - 2 * k); // ease both ends, rather than teleporting at launch
  return { x: c.dx * left, y: c.dy * left };
};
