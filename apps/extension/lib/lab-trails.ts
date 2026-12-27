// Trails and vectors (owner, 2026-12-27): "moving things to have ... a small trace, a tail, or very
// subtle line showing movement ... and maybe some words, direction, vectors, velocity, acceleration
// ... subtle, not overwhelming". The lab feeds where each piece is, every frame, on the game's own
// clock (slow motion slows it, a stopped game stops it); this keeps a short tail per piece and works
// out its velocity and acceleration from it. Pure: document px and seconds in, the same out.

export type TrailPoint = { t: number; x: number; y: number };
export type Trail = {
  obj: string;
  /** The tail, oldest first: the last `keepS` seconds while it moves. */
  points: readonly TrailPoint[];
  /** Velocity, px/s (down is positive), over the last `velS` seconds. */
  vx: number;
  vy: number;
  speed: number;
  /** Acceleration's size, px/s², from the change of velocity over the last `accelS` seconds. */
  accel: number;
};

export type TrailOptions = { keepS: number; velS: number; accelS: number; minSpeed: number };
export const TRAIL_DEFAULTS: TrailOptions = { keepS: 0.5, velS: 0.05, accelS: 0.12, minSpeed: 40 };

/** Velocity between the newest point and the last one at least `span` seconds older (or the oldest). */
const velocityAt = (pts: readonly TrailPoint[], end: number, span: number): { vx: number; vy: number } | null => {
  const b = pts[end];
  if (!b) return null;
  let i = end - 1;
  while (i > 0 && b.t - pts[i]!.t < span) i--;
  const a = pts[i];
  if (!a || b.t <= a.t) return null;
  return { vx: (b.x - a.x) / (b.t - a.t), vy: (b.y - a.y) / (b.t - a.t) };
};

export const createTrails = (o: TrailOptions = TRAIL_DEFAULTS) => {
  const tails = new Map<string, TrailPoint[]>();
  return {
    /** Where every piece is now (game seconds). A piece left out is gone: its tail goes with it. */
    push(t: number, pieces: readonly { obj: string; x: number; y: number }[]): void {
      const here = new Set<string>();
      for (const p of pieces) {
        here.add(p.obj);
        const tail = tails.get(p.obj) ?? [];
        const last = tail.at(-1);
        if (last && last.t >= t) continue; // the same moment again (a stopped game)
        tail.push({ t, x: p.x, y: p.y });
        while (tail.length > 2 && t - tail[0]!.t > Math.max(o.keepS, o.accelS + o.velS)) tail.shift();
        tails.set(p.obj, tail);
      }
      for (const k of [...tails.keys()]) if (!here.has(k)) tails.delete(k);
    },
    /** The pieces moving at least `minSpeed`, fastest first, with their tails. */
    moving(): Trail[] {
      const out: Trail[] = [];
      for (const [obj, pts] of tails) {
        const v = velocityAt(pts, pts.length - 1, o.velS);
        if (!v) continue;
        const speed = Math.hypot(v.vx, v.vy);
        if (speed < o.minSpeed) continue;
        // The velocity a little before, for the acceleration.
        const now = pts.at(-1)!.t;
        let j = pts.length - 1;
        while (j > 0 && now - pts[j]!.t < o.accelS) j--;
        const before = j < pts.length - 1 ? velocityAt(pts, j, o.velS) : null;
        const dt = now - pts[j]!.t;
        const accel = before && dt > 0 ? Math.hypot(v.vx - before.vx, v.vy - before.vy) / dt : 0;
        out.push({ obj, points: pts.filter((p) => now - p.t <= o.keepS), vx: v.vx, vy: v.vy, speed, accel });
      }
      return out.sort((a, b) => b.speed - a.speed);
    },
  };
};

/** A direction as the lab writes it: degrees above the horizontal, the way it's going (right is 0°, up is 90°). */
export const headingDeg = (vx: number, vy: number): number => Math.round((Math.atan2(-vy, vx) * 180) / Math.PI);
