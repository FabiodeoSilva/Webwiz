// Independent geometric oracle for the sampled throws. Do not import the
// collision implementation: a bug in it must not also change this assertion.
export type Pose = Readonly<{ x: number; y: number; w: number; h: number; angle: number }>;
export type Line = Readonly<{ x0: number; x1: number; y: number }>;
const TOLERANCE = 2.5; // one-way tolerance (2 px) plus contact slop

/** Lowest point of the rotated rectangle over the finite line, or null if disjoint. */
export const bottomOver = (s: Pose, line: Line): number | null => {
  const c = Math.cos(s.angle), sin = Math.sin(s.angle);
  const halfX = (Math.abs(c) * s.w + Math.abs(sin) * s.h) / 2;
  const halfY = (Math.abs(sin) * s.w + Math.abs(c) * s.h) / 2;
  if (s.x + halfX < line.x0 || s.x - halfX > line.x1) return null;
  if (c === 1 || (s.x - halfX >= line.x0 && s.x + halfX <= line.x1)) return s.y + halfY;
  const corners = [[-s.w / 2, -s.h / 2], [s.w / 2, -s.h / 2], [s.w / 2, s.h / 2], [-s.w / 2, s.h / 2]].map(([x, y]) => ({
    x: s.x + x! * c - y! * sin,
    y: s.y + x! * sin + y! * c,
  }));
  let low = -Infinity;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i]!, b = corners[(i + 1) % corners.length]!;
    if (a.x >= line.x0 && a.x <= line.x1) low = Math.max(low, a.y);
    for (const edge of [line.x0, line.x1]) {
      if (a.x === b.x || edge < Math.min(a.x, b.x) || edge > Math.max(a.x, b.x)) continue;
      low = Math.max(low, a.y + (b.y - a.y) * (edge - a.x) / (b.x - a.x));
    }
  }
  return low === -Infinity ? null : low;
};

const over = (s: Pose, p: Line) => s.x >= p.x0 && s.x <= p.x1;
const fromAbove = (s: Pose, p: Line) => {
  const bottom = bottomOver(s, p);
  return bottom !== null && bottom <= p.y + TOLERANCE;
};

/** A landing has actual contact, not just a centre horizontally over a row. */
export const touchesRow = (s: Pose, row: readonly Line[]): boolean =>
  row.some((p) => {
    if (s.y > p.y || !over(s, p)) return false;
    const bottom = bottomOver(s, p);
    return bottom !== null && Math.abs(bottom - p.y) <= TOLERANCE;
  });

/**
 * Track a throw starting BEFORE the first step. Keep eligibility during partial
 * penetration, until the footprint leaves the platform. A crossing beyond
 * the end is a legal escape, not a failure. This intentionally tests sampled
 * centre crossings, not every potential substep/grazing contact.
 */
export const crossingOracle = (start: Pose, line: Line) => {
  let previous = start;
  let eligible = fromAbove(start, line);
  return (next: Pose): boolean => {
    let through = false;
    if (previous.y <= line.y && next.y > line.y) {
      const t = (line.y - previous.y) / (next.y - previous.y);
      const x = previous.x + (next.x - previous.x) * t;
      // Side entry can occur in the same step. If the centre entered before
      // crossing, check the pose at entry for an approach from above.
      let enteredAbove = false;
      const dx = next.x - previous.x;
      if (dx !== 0 && !over(previous, line)) {
        const edge = previous.x < line.x0 ? line.x0 : line.x1;
        const entry = (edge - previous.x) / dx;
        if (entry >= 0 && entry <= t) {
          enteredAbove = fromAbove({
            ...previous,
            x: edge,
            y: previous.y + (next.y - previous.y) * entry,
            angle: previous.angle + (next.angle - previous.angle) * entry,
          }, line);
        }
      }
      through = (eligible || enteredAbove) && x >= line.x0 && x <= line.x1 && over(next, line);
    }
    eligible = next.y <= line.y && bottomOver(next, line) !== null && (eligible || fromAbove(next, line));
    previous = next;
    return through;
  };
};
