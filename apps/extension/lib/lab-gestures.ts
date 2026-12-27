// The glove's gestures (owner, 2026-12-27: "make gloves function gesture-wise, not just
// keystrokes"). A stroke is the pointer's path while the button is down; this names it.
// Lab only: what a gesture does is the bench's (flags, time), never the game's. Cut (a stroke
// across) and throw (a flick) reach the game and wait for the architect.

export type StrokePoint = { x: number; y: number; t: number };
export type Gesture =
  | { kind: "swipe"; dir: "left" | "right" | "up" | "down" }
  | { kind: "circle"; centre: { x: number; y: number }; radius: number }
  | null;

export const GESTURE = {
  /** A swipe: at least this far, mostly one way, within this long. */
  swipeMinPx: 70,
  swipeMaxMs: 600,
  /** How straight a swipe is: its run along its main axis over the path walked. */
  swipeStraightness: 0.8,
  /** A circle: the path turns at least this far around its centre and ends near its start. */
  circleMinTurn: 1.6 * Math.PI,
  circleMinRadiusPx: 18,
  circleCloseShare: 0.6,
} as const;

const pathLength = (p: readonly StrokePoint[]) => p.slice(1).reduce((n, q, i) => n + Math.hypot(q.x - p[i]!.x, q.y - p[i]!.y), 0);

/** Names a finished stroke; null when it is none of the glove's gestures. */
export const readGesture = (p: readonly StrokePoint[]): Gesture => {
  if (p.length < 3) return null;
  const first = p[0]!, last = p[p.length - 1]!;
  const dx = last.x - first.x, dy = last.y - first.y;
  const walked = pathLength(p);
  if (walked === 0) return null;
  // A circle first: a closed loop also has a short start-to-end run.
  const cx = p.reduce((n, q) => n + q.x, 0) / p.length, cy = p.reduce((n, q) => n + q.y, 0) / p.length;
  const radius = p.reduce((n, q) => n + Math.hypot(q.x - cx, q.y - cy), 0) / p.length;
  let turn = 0;
  for (let i = 1; i < p.length; i++) {
    let a = Math.atan2(p[i]!.y - cy, p[i]!.x - cx) - Math.atan2(p[i - 1]!.y - cy, p[i - 1]!.x - cx);
    if (a > Math.PI) a -= 2 * Math.PI;
    if (a < -Math.PI) a += 2 * Math.PI;
    turn += a;
  }
  if (radius >= GESTURE.circleMinRadiusPx && Math.abs(turn) >= GESTURE.circleMinTurn && Math.hypot(dx, dy) <= GESTURE.circleCloseShare * 2 * radius) {
    return { kind: "circle", centre: { x: cx, y: cy }, radius };
  }
  const run = Math.max(Math.abs(dx), Math.abs(dy));
  if (run >= GESTURE.swipeMinPx && last.t - first.t <= GESTURE.swipeMaxMs && run / walked >= GESTURE.swipeStraightness) {
    const dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up");
    return { kind: "swipe", dir };
  }
  return null;
};

/** The next time scale for a swipe: right is faster, left slower, down to a stop. */
export const nextScale = (scales: readonly number[], now: number, dir: "left" | "right"): number => {
  // Fastest first, then 0 (stopped) at the end.
  const ladder = [...scales].sort((a, b) => b - a).concat(0);
  const i = ladder.findIndex((s) => s <= now + 1e-9);
  const at = i < 0 ? ladder.length - 1 : i;
  return ladder[Math.max(0, Math.min(ladder.length - 1, at + (dir === "right" ? -1 : 1)))]!;
};
