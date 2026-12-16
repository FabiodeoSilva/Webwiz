import type { Level } from "./level.js";
// M3-C1: fixed-tick melee intent, separate from navigation and damage application.
import type { Command } from "@webwiz/protocol";
import type { Rect } from "./bugs.js";
import type { World, Wizard } from "./world.js";

// F is a presentation action with its original wall-clock timing. X is not.
export const KICK_TIMING = { windup: 65, contact: 100, commit: 140, total: 260 } as const;
/** C1 melee tuning. One simulation tick = 1/60 s. Kept apart from the F portal pose's wall-clock timing. */
export const GROUND_KICK = {
  startupTicks: 4,
  activeTicks: 3,
  recoveryTicks: 8,
  bufferTicks: 5,
  reachBeyondBodyPx: 5,
  footAboveFloorPx: 5,
  horizontalTolerancePx: 7,
  verticalTolerancePx: 5,
} as const;
export const MELEE_TOTAL_TICKS = GROUND_KICK.startupTicks + GROUND_KICK.activeTicks + GROUND_KICK.recoveryTicks;
export type KickAction = { tick: number; facing: -1 | 1; struck: boolean };
export type MeleeImpact = { x: number; y: number; id: number };
export type Melee = { active: KickAction | null; buffered: number };
export type FoeBox = Rect & { id: number };
export type MeleeCandidate = MeleeImpact & { fraction: number };
export const createMelee = (): Melee => ({ active: null, buffered: 0 });
export const cancelMelee = (melee: Melee): void => { melee.active = null; melee.buffered = 0; };

export const canMelee = (w: Wizard) => w.contact.kind === "ground" && w.posture === "stand" && w.locomotion !== "slide";

// The endpoint also drives the existing IK. Positive y is down. The collision
// controller owns root movement, not this animation.
export const meleePoint = (w: Rect, facing: -1 | 1) => ({
  x: w.x + w.w / 2 + facing * (w.w / 2 + GROUND_KICK.reachBeyondBodyPx),
  y: w.y + w.h - GROUND_KICK.footAboveFloorPx,
});

/** Map the tick-based physical strike onto the existing pose's three phases.
 * Contact holds across all active ticks. No change to F's original timing. */
export const meleePoseProgress = (a: KickAction): number => {
  const { startupTicks: startup, activeTicks: active, recoveryTicks: recovery } = GROUND_KICK;
  const time = a.tick <= startup
    ? a.tick / startup * KICK_TIMING.contact
    : a.tick <= startup + active
      ? KICK_TIMING.contact + (a.tick - startup) / active * (KICK_TIMING.commit - KICK_TIMING.contact)
      : KICK_TIMING.commit + (a.tick - startup - active) / recovery * (KICK_TIMING.total - KICK_TIMING.commit);
  return Math.min(1, time / KICK_TIMING.total);
};

type Point = { x: number; y: number };
/** First fraction at which a segment meets an axis-aligned box (slab method).
 * Used with relative motion and an expanded hurtbox, not a big swept AABB
 * that would give false hits along a diagonal. Edges are inclusive. */
export const segmentBox = (a: Point, b: Point, r: Rect): number | null => {
  let lo = 0, hi = 1;
  for (const axis of ["x", "y"] as const) {
    const start = a[axis], delta = b[axis] - start;
    const min = r[axis], max = min + (axis === "x" ? r.w : r.h);
    if (Math.abs(delta) < 1e-9) { if (start < min || start > max) return null; continue; }
    const f0 = (min - start) / delta, f1 = (max - start) / delta;
    lo = Math.max(lo, Math.min(f0, f1));
    hi = Math.min(hi, Math.max(f0, f1));
    if (lo > hi) return null;
  }
  return lo;
};
const center = (r: Rect): Point => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const mix = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** A line top should not block its own standing kick. A solid interior or a
 * different one-way line crossed between the boot and a foe does shield it. */
export const clearStrike = (level: Level, origin: Point, target: Point, targetPlatform?: number): boolean => {
  const x0 = Math.min(origin.x, target.x), x1 = Math.max(origin.x, target.x);
  const y0 = Math.min(origin.y, target.y), y1 = Math.max(origin.y, target.y);
  const eps = 0.01;
  if (level.solidsIn(x0, y0, x1, y1).some(s =>
    s.w > 2 * eps && s.h > 2 * eps && segmentBox(origin, target, { x: s.x + eps, y: s.y + eps, w: s.w - 2 * eps, h: s.h - 2 * eps }) !== null)) return false;
  if (y1 - y0 > eps && level.platformsIn(x0, y0, x1, y1).some(p => {
    if (p.id === targetPlatform || p.y <= y0 + eps || p.y >= y1 - eps) return false;
    const x = origin.x + (target.x - origin.x) * ((p.y - origin.y) / (target.y - origin.y));
    return level.piecesOf(p).some(([a, b]) => x >= a && x <= b);
  })) return false;
  return true;
};

/** One fixed tick, no health/array mutations. An X press is buffered for five
 * ticks; holding X never generates presses. Direction locks when the swing begins.
 * A real jump/drop/crouch still cancels the ground attack (air kick is later). */
export const advanceMelee = (
  world: World, melee: Melee, commands: readonly Command[], enabled: boolean,
  beforeWizard: Rect, foes: readonly FoeBox[], beforeFoes: ReadonlyMap<number, Rect>,
): MeleeCandidate | null => {
  const w = world.wizard;
  if (!enabled) { cancelMelee(melee); return null; }
  if (commands.some(c => c.t === "kick")) melee.buffered = GROUND_KICK.bufferTicks;
  if (melee.active && !canMelee(w)) cancelMelee(melee);
  if (!melee.active && melee.buffered > 0 && canMelee(w)) {
    let facing = w.facing;
    for (const c of commands) if (c.t === "move" && c.x !== 0) facing = c.x;
    melee.active = { tick: 0, facing, struck: false };
    melee.buffered = 0;
  } else if (melee.buffered > 0) melee.buffered--;
  const kick = melee.active;
  if (!kick) return null;
  kick.tick++;
  const active = kick.tick >= GROUND_KICK.startupTicks && kick.tick < GROUND_KICK.startupTicks + GROUND_KICK.activeTicks;
  let winner: (MeleeCandidate & { distance: number }) | null = null;
  if (active && !kick.struck) {
    const end = meleePoint(w, kick.facing);
    // The first active interval is the extension from the body toward the
    // boot. Remaining intervals sweep the already-extended boot, relative to
    // each moving foe. No sweep across a non-active windup interval.
    const previousTip = meleePoint(beforeWizard, kick.facing);
    const originEnd = { x: w.x + w.w / 2, y: end.y };
    const originStart = { x: beforeWizard.x + beforeWizard.w / 2, y: previousTip.y };
    const start = kick.tick === GROUND_KICK.startupTicks
      ? { x: originStart.x + kick.facing * beforeWizard.w * 0.28, y: previousTip.y }
      : previousTip;
    const rx = GROUND_KICK.horizontalTolerancePx, ry = GROUND_KICK.verticalTolerancePx;
    for (const foe of foes) {
      const old = beforeFoes.get(foe.id) ?? foe;
      const a = { x: start.x - old.x, y: start.y - old.y };
      const b = { x: end.x - foe.x, y: end.y - foe.y };
      const fraction = segmentBox(a, b, { x: -rx, y: -ry, w: foe.w + 2 * rx, h: foe.h + 2 * ry });
      if (fraction === null) continue;
      const origin = mix(originStart, originEnd, fraction);
      const target = mix(center(old), center(foe), fraction);
      if ((target.x - origin.x) * kick.facing <= 0 || !clearStrike(world.level, origin, target)) continue;
      const point = mix(start, end, fraction);
      const distance = Math.hypot(target.x - point.x, target.y - point.y);
      if (!winner || fraction < winner.fraction || (fraction === winner.fraction && (distance < winner.distance || (distance === winner.distance && foe.id < winner.id)))) {
        winner = { id: foe.id, x: target.x, y: target.y, fraction, distance };
      }
    }
    if (winner) kick.struck = true;
  }
  if (kick.tick >= MELEE_TOTAL_TICKS) melee.active = null;
  return winner ? { id: winner.id, x: winner.x, y: winner.y, fraction: winner.fraction } : null;
};
