// Damage is applied only here. Types are imported from the species modules;
// those modules may use the same resolver in their focused unit test wrappers.
import type { BugEvent, Hitter, Rect, Swarm } from "./bugs.js";
import type { SpiderEvent } from "./spiders.js";
import type { MeleeCandidate, MeleeImpact } from "./melee.js";
import { detach, type World } from "./world.js";

type DamageEvent = Extract<BugEvent | SpiderEvent, { t: "bugGone" | "spiderGone" | "hurt" | "buggedOut" }>;
export const overlapsCombat = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/** C1 policy: successful player strikes/props defeat a foe before its passive
 * contact damage. The still-living opponents are sorted by ID: no species
 * iteration order decides damage. One heart maximum per tick. C2 adds active
 * enemy strikes/trades; it does not sneak in through this legacy hazard rule. */
export const resolveDamage = (
  world: World, swarm: Swarm, hitters: readonly Hitter[],
  kick: MeleeCandidate | null, dt: number, scope: "all" | "bugs" | "spiders",
): { events: DamageEvent[]; impact: MeleeImpact | null } => {
  const events: DamageEvent[] = [];
  let impact: MeleeImpact | null = null;
  const foes = [
    ...(scope !== "spiders" ? swarm.bugs.map(f => ({ f, kind: "bug" as const })) : []),
    ...(scope !== "bugs" ? swarm.spiders.map(f => ({ f, kind: "spider" as const })) : []),
  ].sort((a, b) => a.f.id - b.f.id);
  const defeated = new Set<number>();
  for (const { f, kind } of foes) {
    const kicked = kick?.id === f.id;
    if (!kicked && !hitters.some(h => h.speed >= world.tuning.squashSpeed && overlapsCombat(h, f))) continue;
    defeated.add(f.id);
    events.push(kind === "bug" ? { t: "bugGone", id: f.id, how: "squashed" } : { t: "spiderGone", id: f.id, how: "squashed" });
    if (kicked && kick) impact = { id: f.id, x: kick.x, y: kick.y };
  }
  if (defeated.size > 0) {
    swarm.bugs = swarm.bugs.filter(f => !defeated.has(f.id));
    swarm.spiders = swarm.spiders.filter(f => !defeated.has(f.id));
  }
  if (scope !== "spiders") swarm.safe = Math.max(0, swarm.safe - dt);
  if (swarm.safe <= 0 && swarm.hearts > 0) {
    const touching = foes.find(({ f }) => !defeated.has(f.id) && overlapsCombat(f, world.wizard));
    if (touching) events.push(...hurtBy(world, swarm, [touching.f]));
  }
  return { events, impact };
};

/** Apply one passive contact hurt. The coordinator counts safety down once. */
export const hurtBy = (world: World, swarm: Swarm, foes: readonly Rect[]): ({ t: "hurt"; hearts: number } | { t: "buggedOut" })[] => {
  const { wizard: w, tuning: t } = world;
  if (swarm.safe > 0 || swarm.hearts <= 0) return [];
  const touching = foes.find(f => overlapsCombat(f, w));
  if (!touching) return [];
  swarm.hearts--;
  swarm.safe = t.hurtInvulnerable;
  const away = w.x + w.w / 2 < touching.x + touching.w / 2 ? -1 : 1;
  detach(w);
  w.vx = away * t.knockbackSpeed;
  w.vy = -0.6 * t.knockbackSpeed;
  return swarm.hearts === 0 ? [{ t: "hurt", hearts: 0 }, { t: "buggedOut" }] : [{ t: "hurt", hearts: swarm.hearts }];
};
