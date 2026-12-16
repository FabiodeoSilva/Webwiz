// C1 production combat coordinator. One fixed step: advance both species,
// collect melee + prop hits, resolve defeats, then passive contact damage.
// C2 will replace passive contact candidates with telegraphed enemy attacks.
import type { Command } from "@webwiz/protocol";
import { advanceBugs, type BugEvent, type Hitter, type Rect, type Swarm } from "./bugs.js";
import { advanceSpiders, cutSilks, type SpiderEvent } from "./spiders.js";
import { advanceMelee, cancelMelee, type Melee, type MeleeImpact } from "./melee.js";
import { resolveDamage } from "./damage.js";
import type { World } from "./world.js";

export type CombatTick = { events: (BugEvent | SpiderEvent)[]; impact: MeleeImpact | null };
export const stepCombat = (
  world: World, swarm: Swarm, melee: Melee, commands: readonly Command[],
  beforeWizard: Rect, view: Rect, rng: () => number, dt: number,
  hitters: readonly Hitter[], enabled: boolean,
): CombatTick => {
  const beforeFoes = new Map<number, Rect>();
  if (melee.active) for (const f of [...swarm.bugs, ...swarm.spiders]) beforeFoes.set(f.id, { x: f.x, y: f.y, w: f.w, h: f.h });
  const events: CombatTick["events"] = [...advanceBugs(world, swarm, view, rng, dt), ...advanceSpiders(world, swarm, view, rng, dt)];
  const candidate = advanceMelee(world, melee, commands, enabled, beforeWizard, [...swarm.bugs, ...swarm.spiders], beforeFoes);
  const result = resolveDamage(world, swarm, hitters, candidate, dt, "all");
  events.push(...result.events, ...cutSilks(world, swarm, hitters));
  if (result.events.some(e => e.t === "hurt")) cancelMelee(melee);
  return { events, impact: result.impact };
};
