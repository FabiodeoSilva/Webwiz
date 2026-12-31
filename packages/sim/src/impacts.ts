// What the wizard does to live words (docs/plans/physics.md, P1, laws L4–L6). He stays
// kinematic: he is no body in the physics world, so walking and jumping load nothing.
// Two things strike, each as a strike record (L4): the X kick, once per kick at its
// first active tick, from the front of his body to the boot; and a landing, judged
// before it resolves (L6), down through the line under his feet. Thrown props strike
// on their own (physics.ts).
import type { JayMatter, PiecePhysics, Tuning } from "@webwiz/content";
import { GROUND_KICK, type Melee } from "./melee.js";
import type { Physics, StrikeRecord } from "./physics.js";
import { type Landing, type Wizard } from "./world.js";

const PX_PER_M = 32;
/** How far above the line a landing's strike starts, and how far into it it reaches, px. */
export const LANDING_FROM_PX = 2;
export const LANDING_DEPTH_PX = 6;
/** The boot's half-height for a kick on words, px: from its point down to the floor's own depth and as far up. */
export const BOOT_HALF_H_PX = GROUND_KICK.footAboveFloorPx + GROUND_KICK.verticalTolerancePx;

/** The smallest word's mass, kg: the floor on every attachment's and boundary's strength. */
export const floorMass = (t: PiecePhysics, wordDensity: number): number => (t.minAreaPx2 * wordDensity) / (PX_PER_M * PX_PER_M);

/**
 * The kick's strike record: at its first active tick only, so one kick strikes once.
 * The boot (a box 2·BOOT_HALF_H_PX tall, centred on its point) swept from the
 * front of his body to the boot and kickReachPx beyond, at
 * kickSpeed (plus his own velocity), lifted by kickLift.
 */
export const kickRecord = (w: Wizard, melee: Melee, t: PiecePhysics): StrikeRecord | null => {
  const kick = melee.active;
  if (!kick || kick.tick !== GROUND_KICK.startupTicks) return null;
  // The boot has a height: its point, give or take BOOT_HALF_H_PX, so it reaches the top
  // of the line ahead of his feet and the line at his shin. On a real page the point
  // itself usually sits in the gap between two lines and would strike nothing.
  const half = BOOT_HALF_H_PX;
  const y = w.y + w.h - GROUND_KICK.footAboveFloorPx;
  const front = w.x + w.w / 2 + (kick.facing * w.w) / 2;
  // Loose matter meets the boot's body through the solver (bootOf); the sweep loads attached
  // material only (ADR-031, the architect's ruling 3), so the prop under him is no target.
  return {
    attachedOnly: true,
    floor: w.y + w.h,
    from: { x: front - kick.facing, y },
    to: { x: front + kick.facing * (GROUND_KICK.reachBeyondBodyPx + t.kickReachPx), y },
    v: { x: kick.facing * t.kickSpeed + w.vx, y: -t.kickLift * t.kickSpeed },
    mass: t.kickMass,
    half: { x: 0, y: half },
  };
};

/** The boot's body stops this far above his feet, px: it meets matter ahead of him, never what he stands on (with no lift, a boot that dips into his support drags it). */
export const BOOT_CLEAR_PX = 1;
/** The kick's boot as a body in Play: a box in px, centred, moving at v. */
export type BootPose = { x: number; y: number; w: number; h: number; vx: number; vy: number };

/**
 * The kick's boot (ADR-031, the architect's ruling 3): a kinematic body in Play for the
 * strike's active steps only, posed from the kick's timing (GROUND_KICK) and reach (content):
 * from the front of his body to the sweep's reach, from his foot's tolerance above the floor
 * down to just above it, at the sweep's velocity. Null at every other step.
 */
export const bootOf = (w: Wizard, melee: Melee, t: PiecePhysics): BootPose | null => {
  const kick = melee.active;
  if (!kick) return null;
  const into = kick.tick - GROUND_KICK.startupTicks;
  if (into < 0 || into >= GROUND_KICK.activeTicks) return null;
  const reach = GROUND_KICK.reachBeyondBodyPx + t.kickReachPx;
  const front = w.x + w.w / 2 + (kick.facing * w.w) / 2;
  const feet = w.y + w.h;
  const top = feet - GROUND_KICK.footAboveFloorPx - GROUND_KICK.verticalTolerancePx;
  const bottom = feet - BOOT_CLEAR_PX;
  return { x: front + (kick.facing * reach) / 2, y: (top + bottom) / 2, w: reach, h: bottom - top, vx: kick.facing * t.kickSpeed + w.vx, vy: -t.kickLift * t.kickSpeed };
};

/**
 * The mass a landing strikes with, kg: what takes the smallest word's attachment at
 * exactly a hardLandingDropPx fall (a tuning proxy for the closing speed, L6).
 */
export const landingMass = (t: PiecePhysics, tuning: Tuning, wordDensity: number): number =>
  (t.attachSpeed * floorMass(t, wordDensity)) / ((1 + t.strikeRestitution) * Math.sqrt(2 * tuning.gravity * tuning.fallGravityMultiplier * t.hardLandingDropPx));

/**
 * How far he has dropped: the top of his time in the air, kept from when he last left
 * the ground, a ledge or a wall, read at a landing.
 */
export type DropWatch = { top: number | null; last: { x: number; y: number } | null };
export const createDropWatch = (): DropWatch => ({ top: null, last: null });
/**
 * Farther than he can move in one step, px: a teleport (placed, respawned, carried by a
 * reflow), never a fall. The controller caps a fall at maxFallSpeed (1100 px/s, 18 px a step).
 */
export const TELEPORT_PX = 64;
/** Forget the fall: respawn, placement and a level change start a fresh one. */
export const resetDrop = (watch: DropWatch): void => {
  watch.top = null;
  watch.last = null;
};
/** After each wizard step: where his fall began (null on the ground; a teleport starts it again). */
export const watchDrop = (watch: DropWatch, w: Wizard): void => {
  if (watch.last && Math.hypot(w.x - watch.last.x, w.y - watch.last.y) > TELEPORT_PX) watch.top = null;
  watch.last = { x: w.x, y: w.y };
  watch.top = w.contact.kind === "air" ? Math.min(watch.top ?? w.y, w.y) : null;
};

/**
 * A landing's strike record (L6), judged before it resolves: down through the line
 * under the whole of his feet (or his hands, on a ledge), every word there taking its
 * share by contact width. Its speed is the fall's: √(2·g·fallMultiplier·drop) from where
 * the fall began, the drop capped at strikeDropMaxPx, never less than his velocity now.
 * His own motion keeps its cap (maxFallSpeed); only the strike carries the whole fall.
 */
export const landingRecord = (landing: Landing, watch: DropWatch, w: Wizard, tuning: Tuning, t: PiecePhysics, wordDensity: number): StrikeRecord => {
  // How far he fell: to his feet on a landing, to his top when his hands catch a ledge.
  const fell = watch.top === null ? 0 : Math.max(0, landing.y - (watch.top + (landing.by === "hands" ? 0 : w.h)));
  const drop = Math.min(fell, t.strikeDropMaxPx ?? Infinity);
  const closing = Math.max(landing.vy, Math.sqrt(2 * tuning.gravity * tuning.fallGravityMultiplier * drop));
  const x = (landing.x0 + landing.x1) / 2;
  return {
    ...(landing.solidId !== undefined ? { supportSolid: landing.solidId } : {}),
    from: { x, y: landing.y - LANDING_FROM_PX },
    to: { x, y: landing.y + LANDING_DEPTH_PX },
    face: { axis: "y", lo: landing.x0, hi: landing.x1 },
    v: { x: landing.vx, y: closing },
    mass: landingMass(t, tuning, wordDensity),
  };
};

/**
 * The landing judge a World takes (L6): strikes the line under his feet with the
 * landing's record. When the struck word comes off the page, `onLoose` runs at once
 * (the caller cuts the loose words out of the level, L2), he goes on falling slowed by
 * what the words took, and the judge says the support broke; the next line down is
 * judged with what's left (at most 3 a step, the world's retries). Nothing breaks: the
 * landing holds.
 */
export const createLandingJudge = (o: {
  /** With `matter`, a break slows him by what it took over his own mass (hard landings, rule 3); the landing's mass only judges whether a line breaks. Without it, over the landing's mass, as before. */
  world: { wizard: Wizard; tuning: Tuning; matter?: Pick<JayMatter, "jayMassKg"> };
  physics: Pick<Physics, "strike">;
  watch: DropWatch;
  pieces: PiecePhysics;
  wordDensity: number;
  onLoose: () => void;
}) => (landing: Landing): boolean => {
  const { wizard: w, tuning } = o.world;
  const record = landingRecord(landing, o.watch, w, tuning, o.pieces, o.wordDensity);
  const result = o.physics.strike(record);
  if (result.hit !== "piece" || result.loose === null) return false;
  o.onLoose();
  // He passes through slower by what the word took; his fall goes on from that speed.
  const g = tuning.gravity * tuning.fallGravityMultiplier;
  const closing = Math.max(0, record.v.y - result.taken / (o.world.matter?.jayMassKg ?? record.mass));
  w.vy = Math.min(w.vy, closing);
  o.watch.top = landing.y - (landing.by === "hands" ? 0 : w.h) - (closing * closing) / (2 * g);
  return true;
};

