// What the wizard does to live pieces (docs/plans/physics.md, P1). He stays kinematic:
// he is no body in the physics world, so walking and jumping load no weld. Two things
// strike: the X kick, once per kick at its first active tick, at the boot; and a hard
// landing, a drop from at least hardLandingDropPx, under his feet. Thrown props strike
// by colliding.
import type { PiecePhysics } from "@webwiz/content";
import { GROUND_KICK, meleePoint, type Melee } from "./melee.js";
import type { LandingContact, StepEvent, Wizard } from "./world.js";

export type StrikeConstraints = { from?: { x: number; y: number }; facing?: -1 | 1; platform?: number };
export type Strike = { at: { x: number; y: number }; impulse: { x: number; y: number }; reach: number; constraints?: StrikeConstraints };

/** How far past a piece's box a kick still meets it, px (the kick's horizontal tolerance against foes). */
export const STRIKE_REACH_PX = GROUND_KICK.horizontalTolerancePx;
/** How far under the feet a hard landing strikes, px: into the top of the line he lands on. */
export const LANDING_DEPTH_PX = 4;

/** The kick's strike: at its first active tick only, so one kick strikes once. */
export const kickStrike = (w: Wizard, melee: Melee, t: PiecePhysics): Strike | null => {
  const kick = melee.active;
  if (!kick || kick.tick !== GROUND_KICK.startupTicks) return null;
  const at = meleePoint(w, kick.facing);
  return { at, impulse: { x: kick.facing * t.kickImpulse, y: -t.kickLift * t.kickImpulse }, reach: STRIKE_REACH_PX, constraints: { from: { x: w.x + w.w / 2, y: at.y }, facing: kick.facing } };
};

/**
 * How far he has dropped: the top of his time in the air, kept from when he last left
 * the ground, a ledge or a wall (a wall slide is slow), read at the landing.
 */
export type DropWatch = { top: number | null };
export const createDropWatch = (): DropWatch => ({ top: null });

/** After each wizard step: the hard landing's strike, if he landed this step from high enough. */
export const landingStrike = (watch: DropWatch, w: Wizard, events: readonly StepEvent[], t: PiecePhysics, contact?: LandingContact): Strike | null => {
  const landed = events.some((e) => e.t === "landed" || e.t === "landedOnProp");
  const top = watch.top;
  watch.top = w.contact.kind === "air" ? Math.min(top ?? w.y, w.y) : null;
  if (!landed || top === null || w.contact.kind !== "ground" || w.contact.surface.kind !== "platform") return null;
  if (contact && (contact.surface.kind !== "platform" || contact.surface.id !== w.contact.surface.id || contact.speed < t.landingSpeedMin)) return null;
  const drop = w.y - top;
  if (!(drop >= t.hardLandingDropPx)) return null;
  const k = Math.min(2, Math.sqrt(drop / t.hardLandingDropPx));
  return { at: { x: w.x + w.w / 2, y: w.y + w.h + LANDING_DEPTH_PX }, impulse: { x: 0, y: k * t.landingImpulse }, reach: 0, constraints: { platform: w.contact.surface.id } };
};
