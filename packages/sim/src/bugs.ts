// M3 combat prototype: bugs (owner, 2026-12-16). Plain data, stepped after the
// wizard each fixed step. They spawn on lines in view near him (the seeded generator
// picks where), at most bugMax at once; crawl along their line and turn at its ends;
// crawl toward him when he stands on their line; walk into a hole's cut and fall off
// the page, gone. A touch costs a heart, knocks him away and keeps him safe for
// hurtInvulnerable; at zero hearts he's bugged out (the game respawns him). A thrown
// prop moving fast enough squashes one (`hitters`). No DOM, no clocks.
import type { Spider } from "./spiders.js";
import { detach, groundOf, type World } from "./world.js";

/** A rectangle in document coordinates. */
export type Rect = { x: number; y: number; w: number; h: number };

export type Bug = {
  id: number;
  x: number;
  y: number;
  w: number;
  h: number;
  dir: -1 | 1;
  /** The line it crawls on; null while falling. */
  platform: number | null;
  vy: number;
  falling: boolean;
};

export type Swarm = {
  bugs: Bug[];
  /** M3 part 2 (spiders.ts): stepped by stepSpiders, after the bugs. */
  spiders: Spider[];
  /** Seconds until the next spider. */
  spiderSpawnIn: number;
  nextId: number;
  /** Seconds until the next spawn. */
  spawnIn: number;
  hearts: number;
  /** Seconds he's still safe after a hit. */
  safe: number;
};

export type BugEvent =
  | { t: "bugSpawned"; id: number }
  | { t: "bugGone"; id: number; how: "fell" | "squashed" | "far" }
  | { t: "hurt"; hearts: number }
  | { t: "buggedOut" };

/** A thrown prop this step: its box and speed (px/s). */
export type Hitter = Rect & { speed: number };

export const BUG_W = 14;
export const BUG_H = 8;
/** A line needs this much room for a bug to spawn on it. */
const SPAWN_ROOM = BUG_W * 3;
/** Never spawned closer to him than this, px. */
const SPAWN_CLEAR = 120;

export const createSwarm = (t: World["tuning"]): Swarm => ({ bugs: [], spiders: [], spiderSpawnIn: t.spiderSpawnEvery, nextId: 1, spawnIn: t.bugSpawnEvery, hearts: t.hearts, safe: 0 });

/** Full hearts and no bugs: after being bugged out, or on a new level. */
export const resetSwarm = (swarm: Swarm, t: World["tuning"]): void => {
  swarm.bugs = [];
  swarm.spiders = [];
  swarm.spiderSpawnIn = t.spiderSpawnEvery;
  swarm.hearts = t.hearts;
  swarm.safe = 0;
  swarm.spawnIn = t.bugSpawnEvery;
};

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export const stepBugs = (world: World, swarm: Swarm, view: Rect, rng: () => number, dt: number, hitters: readonly Hitter[] = []): BugEvent[] => {
  const { wizard: w, level, tuning: t } = world;
  const events: BugEvent[] = [];
  const cx = w.x + w.w / 2;
  const his = groundOf(w);
  const onLine = his?.kind === "platform" ? his.id : null;

  // Free slots before deciding whether another bug can spawn.
  const far = (b: Bug) => Math.abs(b.x + b.w / 2 - cx) > 2 * t.bugSpawnRange || (Math.abs(b.y + b.h / 2 - (w.y + w.h / 2)) > 2 * t.bugSpawnRange && (b.y + b.h < view.y || b.y > view.y + view.h));
  swarm.bugs = swarm.bugs.filter((b) => {
    if (!far(b)) return true;
    events.push({ t: "bugGone", id: b.id, how: "far" });
    return false;
  });

  // Spawn: on a line in view, within range of him, not on top of him.
  swarm.spawnIn -= dt;
  if (swarm.spawnIn <= 0) {
    swarm.spawnIn = t.bugSpawnEvery;
    if (swarm.bugs.length < t.bugMax) {
      const r = t.bugSpawnRange;
      const spots: { p: number; a: number; b: number; y: number }[] = [];
      const x0 = Math.max(view.x, cx - r);
      const y0 = Math.max(view.y, w.y + w.h / 2 - r);
      const x1 = Math.min(view.x + view.w, cx + r);
      const y1 = Math.min(view.y + view.h, w.y + w.h / 2 + r);
      for (const p of x1 > x0 && y1 > y0 ? level.platformsIn(x0, y0, x1, y1) : []) {
        if (p.y < view.y || p.y > view.y + view.h) continue;
        for (const [a, b] of level.piecesOf(p)) {
          const lo = Math.max(a, view.x, cx - r);
          const hi = Math.min(b - BUG_W, view.x + view.w - BUG_W, cx + r - BUG_W);
          if (b - a >= SPAWN_ROOM && hi > lo) spots.push({ p: p.id, a: lo, b: hi, y: p.y });
        }
      }
      for (let tries = 0; tries < 4 && spots.length > 0; tries++) {
        const s = spots[Math.floor(rng() * spots.length)] as (typeof spots)[number];
        const x = s.a + rng() * (s.b - s.a);
        if (Math.abs(x + BUG_W / 2 - cx) < SPAWN_CLEAR && Math.abs(s.y - (w.y + w.h)) < SPAWN_CLEAR) continue;
        const id = swarm.nextId++;
        swarm.bugs.push({ id, x, y: s.y - BUG_H, w: BUG_W, h: BUG_H, dir: rng() < 0.5 ? -1 : 1, platform: s.p, vy: 0, falling: false });
        events.push({ t: "bugSpawned", id });
        break;
      }
    }
  }

  const gone = new Set<number>();
  for (const bug of swarm.bugs) {
    if (bug.falling) {
      bug.vy = Math.min(bug.vy + t.gravity * dt, t.maxFallSpeed);
      bug.y += bug.vy * dt;
      if (bug.y > level.height) {
        gone.add(bug.id);
        events.push({ t: "bugGone", id: bug.id, how: "fell" });
      }
      continue;
    }
    const p = bug.platform === null ? undefined : level.platforms[bug.platform];
    const mid = bug.x + bug.w / 2;
    const piece = p ? level.piecesOf(p).find(([a, b]) => mid >= a && mid <= b) : undefined;
    if (!p || !piece) {
      // Its line went (a hole under it, a rescan): it falls.
      bug.falling = true;
      bug.platform = null;
      continue;
    }
    const chasing = onLine === p.id;
    if (chasing) bug.dir = cx < mid ? -1 : 1;
    const speed = chasing ? t.bugChaseSpeed : t.bugSpeed;
    let x = bug.x + bug.dir * speed * dt;
    const [a, b] = piece;
    if (x < a || x + bug.w > b) {
      const lineEnd = x < a ? a <= p.x0 : b >= p.x1;
      if (lineEnd) {
        // The line's own end: it turns (or, chasing him past it, waits at the end).
        x = Math.max(a, Math.min(b - bug.w, x));
        if (!chasing) bug.dir = bug.dir === 1 ? -1 : 1;
      }
      // Otherwise a hole's cut: it crawls on, and falls once its middle is over the gap.
    }
    bug.x = x;
  }

  // Squashed by a thrown prop moving fast enough.
  for (const bug of swarm.bugs) {
    if (gone.has(bug.id)) continue;
    if (hitters.some((h) => h.speed >= t.squashSpeed && overlaps(h, bug))) {
      gone.add(bug.id);
      events.push({ t: "bugGone", id: bug.id, how: "squashed" });
    }
  }

  // Far behind him: gone quietly, to make room near him.
  for (const bug of swarm.bugs) {
    if (!gone.has(bug.id) && far(bug)) {
      gone.add(bug.id);
      events.push({ t: "bugGone", id: bug.id, how: "far" });
    }
  }
  if (gone.size > 0) swarm.bugs = swarm.bugs.filter((b) => !gone.has(b.id));

  // A touch: a heart, knockback away from the bug, a safe spell.
  swarm.safe = Math.max(0, swarm.safe - dt);
  events.push(...hurtBy(world, swarm, swarm.bugs));
  return events;
};

/**
 * A touch by any of `foes` (bugs, spiders) while he isn't safe: a heart, knockback
 * away from it, a safe spell; at zero hearts, bugged out. Counting the spell down is
 * stepBugs' job, once a step.
 */
export const hurtBy = (world: World, swarm: Swarm, foes: readonly Rect[]): ({ t: "hurt"; hearts: number } | { t: "buggedOut" })[] => {
  const { wizard: w, tuning: t } = world;
  if (swarm.safe > 0 || swarm.hearts <= 0) return [];
  const touching = foes.find((f) => overlaps(f, w));
  if (!touching) return [];
  swarm.hearts--;
  swarm.safe = t.hurtInvulnerable;
  const away = w.x + w.w / 2 < touching.x + touching.w / 2 ? -1 : 1;
  detach(w);
  w.vx = away * t.knockbackSpeed;
  w.vy = -0.6 * t.knockbackSpeed;
  return swarm.hearts === 0 ? [{ t: "hurt", hearts: 0 }, { t: "buggedOut" }] : [{ t: "hurt", hearts: swarm.hearts }];
};
