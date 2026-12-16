// M3 part 2: spiders (architect, 2026-12-16; the builder's reading, approved by the
// owner). Plain data, stepped after the bugs each fixed step, sharing their hearts
// and safe spell. A spider is in one of four modes:
// - hang: on silk from a point under a line. It notices the wizard only when at most
//   `spiderChaseLines` lines lie between them; then it crawls along its line toward
//   him and, once he's beneath, drops on its silk to his height. Otherwise it climbs
//   back up to a short rest length.
// - wall: on a side of a solid (an image, a table, the infobox), crawling up and down
//   it and turning at its ends; when it notices him it crawls toward his height.
// - falling: its silk was cut by a thrown prop, or its line or wall went (a hole). It
//   lands on a line it crosses, or falls off the page and is gone.
// - crawl: landed on a line, it crawls like a bug: turns at the line's ends, falls
//   through a hole's cut.
// A touch costs a heart (when he isn't safe); a thrown prop moving at `squashSpeed`
// squashes one. No DOM, no clocks; the seeded generator places them.
import type { Hitter, Rect, Swarm } from "./bugs.js";
import { resolveDamage, overlapsCombat } from "./damage.js";
import type { Platform } from "./level.js";
import type { World } from "./world.js";

export type SpiderMode = "hang" | "wall" | "falling" | "crawl";

export type Spider = {
  id: number;
  /** Its body, document px. */
  x: number;
  y: number;
  w: number;
  h: number;
  mode: SpiderMode;
  /** hang: where its silk is fixed (on its line's underside). */
  ax: number;
  ay: number;
  /** hang: silk length from the fixing point to the body's top. */
  len: number;
  /** hang and crawl: its line's platform id. */
  line: number | null;
  /** wall: the solid's id and which side (-1 left face, 1 right face). */
  wall: { solid: number; side: -1 | 1 } | null;
  /** crawl: left or right; wall: up (-1) or down (1). */
  dir: -1 | 1;
  vy: number;
};

export type SpiderEvent =
  | { t: "spiderSpawned"; id: number; mode: "hang" | "wall" }
  | { t: "spiderGone"; id: number; how: "fell" | "squashed" | "far" }
  | { t: "silkCut"; id: number }
  | { t: "hurt"; hearts: number }
  | { t: "buggedOut" };

export const SPIDER_W = 12;
export const SPIDER_H = 10;
/** The silk's length at rest, px. */
export const SILK_REST = 16;
/** The longest silk, px. */
export const SILK_MAX = 480;
/** He's beneath a hanging spider when his middle is this close to its silk, px. */
const BENEATH = 40;
/** Never spawned closer to him than this, px. */
const SPAWN_CLEAR = 120;
/** A solid needs this much height for a spider to spawn on its side, px. */
const WALL_ROOM = SPIDER_H * 4;

/** The piece of a line (between holes) that holds x, or undefined. */
const pieceAt = (world: World, p: Platform, x: number) => world.level.piecesOf(p).find(([a, b]) => x >= a && x <= b);

/**
 * Lines between two heights in the column at x, not counting a line at either end:
 * how a spider tells whether he's near enough to come after him.
 */
export const linesBetween = (world: World, x: number, y0: number, y1: number): number => {
  const top = Math.min(y0, y1);
  const bottom = Math.max(y0, y1);
  return world.level.platformsIn(x - 1, top, x + 1, bottom).filter((p) => p.y > top + 1 && p.y < bottom - 1 && world.level.piecesOf(p).some(([a, b]) => a <= x && b >= x)).length;
};

const placeHanging = (s: Spider) => {
  s.x = s.ax - s.w / 2;
  s.y = s.ay + s.len;
};

const startFalling = (s: Spider) => {
  s.mode = "falling";
  s.line = null;
  s.wall = null;
  s.vy = 0;
};

const spawn = (world: World, swarm: Swarm, view: Rect, rng: () => number): Spider | null => {
  const { wizard: w, level, tuning: t } = world;
  const cx = w.x + w.w / 2;
  const r = t.bugSpawnRange;
  const x0 = Math.max(view.x, cx - r);
  const x1 = Math.min(view.x + view.w, cx + r);
  const cy = w.y + w.h / 2;
  const y0 = Math.max(view.y, cy - r);
  const y1 = Math.min(view.y + view.h, cy + r);
  if (x1 <= x0 || y1 <= y0) return null;
  type Spot = { kind: "hang"; line: number; a: number; b: number; y: number } | { kind: "wall"; solid: number; side: -1 | 1; x: number; y0: number; y1: number };
  const spots: Spot[] = [];
  for (const p of level.platformsIn(x0, y0, x1, y1)) {
    if (p.y < view.y || p.y > view.y + view.h) continue;
    for (const [a, b] of level.piecesOf(p)) {
      const lo = Math.max(a, x0) + SPIDER_W;
      const hi = Math.min(b, x1) - SPIDER_W;
      if (hi > lo) spots.push({ kind: "hang", line: p.id, a: lo, b: hi, y: p.y });
    }
  }
  for (const s of level.solidsIn(x0, y0, x1, y1)) {
    if (s.h < WALL_ROOM) continue;
    for (const side of [-1, 1] as const) {
      const x = side === -1 ? s.x - SPIDER_W : s.x + s.w;
      const top = Math.max(s.y, y0);
      const bottom = Math.min(s.y + s.h - SPIDER_H, y1 - SPIDER_H);
      if (x >= x0 && x + SPIDER_W <= x1 && bottom >= top) spots.push({ kind: "wall", solid: s.id, side, x, y0: top, y1: bottom });
    }
  }
  // The kind first, half and half when both are in view (lines far outnumber walls), then the spot.
  const hangs = spots.filter((s) => s.kind === "hang");
  const walls = spots.filter((s) => s.kind === "wall");
  for (let tries = 0; tries < 4 && spots.length > 0; tries++) {
    const pool = walls.length === 0 ? hangs : hangs.length === 0 ? walls : rng() < 0.5 ? hangs : walls;
    const spot = pool[Math.floor(rng() * pool.length)] as Spot;
    const id = swarm.nextId;
    let s: Spider;
    if (spot.kind === "hang") {
      const ax = spot.a + rng() * (spot.b - spot.a);
      s = { id, x: 0, y: 0, w: SPIDER_W, h: SPIDER_H, mode: "hang", ax, ay: spot.y, len: SILK_REST, line: spot.line, wall: null, dir: 1, vy: 0 };
      placeHanging(s);
    } else {
      const y = spot.y0 + rng() * (spot.y1 - spot.y0);
      s = { id, x: spot.x, y, w: SPIDER_W, h: SPIDER_H, mode: "wall", ax: 0, ay: 0, len: 0, line: null, wall: { solid: spot.solid, side: spot.side }, dir: rng() < 0.5 ? -1 : 1, vy: 0 };
    }
    if (Math.abs(s.x + s.w / 2 - cx) < SPAWN_CLEAR && Math.abs(s.y + s.h / 2 - (w.y + w.h / 2)) < SPAWN_CLEAR) continue;
    swarm.nextId++;
    return s;
  }
  return null;
};

export const advanceSpiders = (world: World, swarm: Swarm, view: Rect, rng: () => number, dt: number): SpiderEvent[] => {
  const { wizard: w, level, tuning: t } = world;
  const events: SpiderEvent[] = [];
  const cx = w.x + w.w / 2;
  const cy = w.y + w.h / 2;
  const feet = w.y + w.h;

  const far = (s: Spider) => Math.abs(s.x + s.w / 2 - cx) > 2 * t.bugSpawnRange || (Math.abs(s.y + s.h / 2 - cy) > 2 * t.bugSpawnRange && (s.y + s.h < view.y || s.y > view.y + view.h));
  swarm.spiders = swarm.spiders.filter((s) => {
    if (!far(s)) return true;
    events.push({ t: "spiderGone", id: s.id, how: "far" });
    return false;
  });
  swarm.spiderSpawnIn -= dt;
  if (swarm.spiderSpawnIn <= 0) {
    swarm.spiderSpawnIn = t.spiderSpawnEvery;
    if (swarm.spiders.length < t.spiderMax) {
      const s = spawn(world, swarm, view, rng);
      if (s) {
        swarm.spiders.push(s);
        events.push({ t: "spiderSpawned", id: s.id, mode: s.mode as "hang" | "wall" });
      }
    }
  }

  const gone = new Set<number>();
  for (const s of swarm.spiders) {
    const mid = s.x + s.w / 2;
    if (s.mode === "hang") {
      const p = s.line === null ? undefined : level.platforms[s.line];
      const piece = p ? pieceAt(world, p, s.ax) : undefined;
      if (!p || !piece) {
        startFalling(s); // its line went under the silk's fixing point
        continue;
      }
      const notices = feet > s.ay && linesBetween(world, s.ax, s.ay, feet) <= t.spiderChaseLines;
      if (notices) {
        // Along its line toward him, then down its silk to his height once he's beneath.
        const step = Math.sign(cx - s.ax) * Math.min(Math.abs(cx - s.ax), t.spiderSpeed * dt);
        s.ax = Math.max(piece[0], Math.min(piece[1], s.ax + step));
      }
      const beneath = notices && Math.abs(cx - s.ax) < BENEATH;
      const want = beneath ? Math.min(SILK_MAX, Math.max(SILK_REST, cy - s.h / 2 - s.ay)) : SILK_REST;
      if (s.len < want) s.len = Math.min(want, s.len + t.spiderDropSpeed * dt);
      else if (s.len > want) s.len = Math.max(want, s.len - t.spiderClimbSpeed * dt);
      placeHanging(s);
      continue;
    }
    if (s.mode === "wall") {
      const solid = s.wall ? level.solids[s.wall.solid] : undefined;
      if (!solid || !level.solidsIn(solid.x, solid.y, solid.x + solid.w, solid.y + solid.h).some((o) => o.id === solid.id)) {
        startFalling(s); // its wall went (a hole took it out, or a rescan)
        continue;
      }
      const top = solid.y;
      const bottom = solid.y + solid.h - s.h;
      const notices = linesBetween(world, cx, s.y + s.h / 2, feet) <= t.spiderChaseLines;
      if (notices) {
        const target = Math.max(top, Math.min(bottom, cy - s.h / 2));
        s.dir = target < s.y ? -1 : 1;
        s.y += Math.sign(target - s.y) * Math.min(Math.abs(target - s.y), t.spiderSpeed * dt);
      } else {
        s.y += s.dir * t.spiderSpeed * dt;
        if (s.y <= top || s.y >= bottom) {
          s.y = Math.max(top, Math.min(bottom, s.y));
          s.dir = s.dir === 1 ? -1 : 1;
        }
      }
      s.x = s.wall!.side === -1 ? solid.x - s.w : solid.x + solid.w;
      continue;
    }
    if (s.mode === "falling") {
      const before = s.y + s.h;
      s.vy = Math.min(s.vy + t.gravity * dt, t.maxFallSpeed);
      s.y += s.vy * dt;
      const after = s.y + s.h;
      const landing = level
        .platformsIn(mid - 1, before, mid + 1, after)
        .filter((p) => p.y >= before && p.y <= after && pieceAt(world, p, mid))
        .sort((a, b) => a.y - b.y)[0];
      if (landing) {
        s.mode = "crawl";
        s.line = landing.id;
        s.y = landing.y - s.h;
        s.vy = 0;
        s.dir = cx < mid ? -1 : 1;
      } else if (s.y > level.height) {
        gone.add(s.id);
        events.push({ t: "spiderGone", id: s.id, how: "fell" });
      }
      continue;
    }
    // crawl: as a bug does.
    const p = s.line === null ? undefined : level.platforms[s.line];
    const piece = p ? pieceAt(world, p, mid) : undefined;
    if (!p || !piece) {
      startFalling(s);
      continue;
    }
    let x = s.x + s.dir * t.spiderSpeed * dt;
    const [a, b] = piece;
    if ((x < a && a <= p.x0) || (x + s.w > b && b >= p.x1)) {
      x = Math.max(a, Math.min(b - s.w, x));
      s.dir = s.dir === 1 ? -1 : 1;
    }
    s.x = x;
  }

  for (const s of swarm.spiders) {
    if (!gone.has(s.id) && far(s)) {
      gone.add(s.id);
      events.push({ t: "spiderGone", id: s.id, how: "far" });
    }
  }
  if (gone.size > 0) swarm.spiders = swarm.spiders.filter((s) => !gone.has(s.id));

  return events;
};

/** Cut only silk belonging to surviving spiders, after body hits. */
export const cutSilks = (world: World, swarm: Swarm, hitters: readonly Hitter[]): SpiderEvent[] => {
  const events: SpiderEvent[] = [];
  for (const s of swarm.spiders) {
    if (s.mode !== "hang") continue;
    const silk: Rect = { x: s.ax - 1, y: s.ay, w: 2, h: s.len };
    if (hitters.some(h => h.speed >= world.tuning.silkCutSpeed && overlapsCombat(h, silk))) {
      startFalling(s);
      events.push({ t: "silkCut", id: s.id });
    }
  }
  return events;
};

/** Focused species stepping for the existing unit suites. Production uses stepCombat. */
export const stepSpiders = (world: World, swarm: Swarm, view: Rect, rng: () => number, dt: number, hitters: readonly Hitter[] = []): SpiderEvent[] => [
  ...advanceSpiders(world, swarm, view, rng, dt),
  ...resolveDamage(world, swarm, hitters, null, dt, "spiders").events.filter((e): e is Exclude<typeof e, { t: "bugGone" }> => e.t !== "bugGone"),
  ...cutSilks(world, swarm, hitters),
];
