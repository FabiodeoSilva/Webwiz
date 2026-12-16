// Draft M3 melee: a deterministic grounded kick, separate from browser navigation.
// Attack start, interruption, impact and recovery use fixed-step simulation time.
import type { Command } from "@webwiz/protocol";
import type { Swarm } from "./bugs.js";
import type { World, Wizard } from "./world.js";

export const KICK_TIMING = { windup: 65, contact: 100, commit: 140, total: 260 } as const;
export type KickAction = { elapsed: number; facing: -1 | 1; struck: boolean };
export type MeleeImpact = { x: number; y: number; id: number };
export type Melee = { active: KickAction | null };
export const createMelee = (): Melee => ({ active: null });
export const cancelMelee = (melee: Melee): void => { melee.active = null; };

const canKick = (w: Wizard) => w.contact.kind === "ground" && w.posture === "stand" &&
  w.locomotion !== "slide" && Math.abs(w.vx) <= 80;

// Same target drives the leg's IK and the contact box. All coordinates are document px.
export const meleePoint = (w: Wizard, facing: -1 | 1) => ({
  x: w.x + w.w / 2 + facing * (w.w / 2 + 5),
  y: w.y + w.h - 5,
});

/** Only the first contact frame can hit; one foe wins by distance then local ID.
 * Never hits through a solid, behind Jay, or on another line outside the foot's reach.
 * No page operations, no inventory mutation and no RNG. */
export const stepMelee = (world: World, swarm: Swarm, melee: Melee, commands: readonly Command[], dt: number, enabled = true): MeleeImpact | null => {
  const w = world.wizard;
  if (!enabled || !canKick(w) || (melee.active && w.facing !== melee.active.facing)) {
    cancelMelee(melee);
    return null;
  }
  if (!melee.active && commands.some(c => c.t === "kick")) {
    melee.active = { elapsed: 0, facing: w.facing, struck: false };
  }
  const kick = melee.active;
  if (!kick) return null;
  kick.elapsed += dt * 1000;
  let hit: MeleeImpact | null = null;
  if (!kick.struck && kick.elapsed >= KICK_TIMING.contact - 1e-6) {
    kick.struck = true;
    const point = meleePoint(w, kick.facing);
    const cx = w.x + w.w / 2;
    const foes = [...swarm.bugs, ...swarm.spiders]
      .filter(f => {
        const fx = f.x + f.w / 2;
        if ((fx - cx) * kick.facing <= 0 || point.x < f.x - 7 || point.x > f.x + f.w + 7 ||
            point.y < f.y - 5 || point.y > f.y + f.h + 5) return false;
        // Ray along the foot's height: a solid face shields a foe, but its top does not.
        const a = Math.min(cx, fx), b = Math.max(cx, fx);
        return !world.level.solidsIn(a, point.y - 1, b, point.y + 1).some(s =>
          s.x < b && s.x + s.w > a && s.y < point.y && s.y + s.h > point.y
        );
      })
      .sort((a, b) => Math.abs(a.x + a.w / 2 - point.x) - Math.abs(b.x + b.w / 2 - point.x) || a.id - b.id);
    const foe = foes[0];
    if (foe) {
      swarm.bugs = swarm.bugs.filter(f => f.id !== foe.id);
      swarm.spiders = swarm.spiders.filter(f => f.id !== foe.id);
      hit = { id: foe.id, x: foe.x + foe.w / 2, y: foe.y + foe.h / 2 };
    }
  }
  if (kick.elapsed >= KICK_TIMING.total) cancelMelee(melee);
  return hit;
};
