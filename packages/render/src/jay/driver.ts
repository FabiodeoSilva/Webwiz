// Drives Jay's motions from the sim's wizard, each drawn frame: which motion, how far through
// it, the gait phase by distance travelled, and the lab's short cross-fades at changes (ported
// from the movement lab 03.1's posePlan / desiredPose / presenter). Presentation memory only:
// nothing here feeds back into the sim. Pure: time arrives as dt.
import { GAITS, isGait, worldBlend, type MotionId, type Movement, type Surroundings } from "./motion.js";
import { clamp, lerp, mod, smooth, JOINTS, type Pose, type Vec3 } from "./skeleton.js";

/** What the driver reads from the sim each drawn frame (px, px/s, y down). */
export type JayInput = {
  contact: "ground" | "wall" | "ledge" | "air";
  /** The wall's or ledge's side; 0 otherwise. */
  side: -1 | 0 | 1;
  vx: number;
  vy: number;
  facing: -1 | 1;
  posture: "stand" | "crouch";
  locomotion: "walk" | "sprint" | "slide";
  carrying: boolean;
  airJumpsLeft: number;
  /** Dropping through a platform. */
  dropping: boolean;
  /** The drawn climb's progress, 0 to 1, or null when not climbing. */
  climb: number | null;
  /** Hanging or climbing: the ledge's corner from his feet (px; dx toward his side, dy up). */
  ledge: { dx: number; dy: number } | null;
};

/** The game's speeds, which the lab's gait speeds map onto. */
export type JaySpeeds = { walkSpeed: number; runSpeed: number; sprintSpeed: number; jumpSpeed: number; maxFallSpeed: number };

/** His drawn height, hat tip to slippers, px (the owner's call). The box the sim moves is only his feet. */
export const JAY_HEIGHT_PX = 220;
/** Lab metres per drawn px: drawn, he is the lab figure's 1.75 m. */
export const JAY_M_PER_PX = 1.75 / JAY_HEIGHT_PX;
/** His drawn body over a box the sim moves (his feet): as wide, JAY_HEIGHT_PX tall, on the same feet. */
export const jayBody = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x, y: b.y + b.h - JAY_HEIGHT_PX, w: b.w, h: JAY_HEIGHT_PX });
/** Where the lab's hang grips, m from his feet: forward and up. */
const LAB_GRIP = { z: 0.47, top: 1.57 } as const;

/** A posed frame; `offset` moves his drawn feet off the box's (px, screen axes): hanging, his hands are on the corner. */
export type JayFrame = { pose: Pose; facing: -1 | 1; motion: MotionId; offset: { x: number; y: number } };

/** His rest pose, standing: the measure every drawn angle is taken from. */
export const jayRest = (movement: Movement): Pose =>
  movement.contacts(movement.pose("idle", 0, 0, 0.75), "idle", 0, { ground: true, ledge: null, wallZ: null, floorBelow: null });

export const createJayDriver = (movement: Movement, speeds: () => JaySpeeds) => {
  const STRENGTH = 0.75;
  let time = 0;
  let mode: MotionId = "idle";
  let modeTime = 0;
  let idleTime = 0;
  let airTime = 0;
  let landTime = 0;
  let phase = 0;
  let lastContact: JayInput["contact"] = "ground";
  let lastAirJumps = Infinity;
  let airKind: "jump" | "double" | "walljump" = "jump";
  // Cross-fades (the lab's presenter).
  let last: Pose | null = null;
  let from: Pose | null = null;
  let elapsed = 0;
  let key = "";
  let lastFacing: -1 | 1 = 1;

  /** The game's speed as the lab's: walk, run and sprint speeds line up with its gaits'. */
  const labSpeed = (px: number): number => {
    const s = speeds();
    const v = Math.abs(px);
    if (v <= s.walkSpeed) return (GAITS.walk.speed * v) / s.walkSpeed;
    if (v <= s.runSpeed) return lerp(GAITS.walk.speed, GAITS.run.speed, (v - s.walkSpeed) / Math.max(1, s.runSpeed - s.walkSpeed));
    return lerp(GAITS.run.speed, GAITS.sprint.speed, clamp((v - s.runSpeed) / Math.max(1, s.sprintSpeed - s.runSpeed)));
  };
  const setMode = (m: MotionId) => {
    if (m !== mode) {
      mode = m;
      modeTime = 0;
    }
  };

  const plan = (i: JayInput): { id: MotionId; u: number } => {
    const s = speeds();
    switch (mode) {
      case "jump":
      case "double":
      case "walljump": {
        // Through the lab's key poses by vertical speed: launch → apex while rising, apex → fall after.
        const up = clamp(-i.vy / s.jumpSpeed);
        const down = clamp(i.vy / (0.6 * s.maxFallSpeed));
        const [launch, apex, fall] = mode === "double" ? [0.48, 0.61, 0.8] : mode === "walljump" ? [0.34, 0.56, 0.78] : [0.175, 0.4, 0.79];
        const u = i.vy < 0 ? lerp(apex, launch, up) : lerp(apex, fall, down);
        // An air jump's coil and burst play out first.
        if (mode === "double" && airTime < 0.18) return { id: mode, u: lerp(0.39, 0.48, airTime / 0.18) };
        if (mode === "walljump" && airTime < 0.12) return { id: mode, u: lerp(0.17, 0.34, airTime / 0.12) };
        return { id: mode, u };
      }
      case "hang":
      case "wallslide":
        return { id: mode, u: mod(modeTime / 1.3) };
      case "climb":
        return { id: mode, u: clamp(i.climb ?? 1) };
      case "crouch":
        return { id: mode, u: 0.5 };
      case "idle":
        return { id: mode, u: mod(idleTime / 4.8) };
      case "slide":
        return { id: mode, u: clamp(modeTime / 0.65) };
      case "drop":
        return { id: mode, u: clamp(modeTime / 0.38) };
      default:
        return { id: mode, u: phase };
    }
  };

  return {
    /** Resets every cosmetic state (pause, teleport, a new page). */
    reset() {
      last = from = null;
      key = "";
      elapsed = 0;
      landTime = airTime = idleTime = modeTime = 0;
      lastContact = "ground";
      lastAirJumps = Infinity;
    },
    step(i: JayInput, dtIn: number): JayFrame {
      const dt = Math.max(0, Math.min(0.1, dtIn));
      time += dt;
      modeTime += dt;
      landTime = Math.max(0, landTime - dt);
      const v = labSpeed(i.vx);
      const was = lastContact;
      // Events: leaving the ground or a wall, an air jump, landing.
      if (i.contact === "air") {
        if (lastContact === "wall" && i.vy < 0) airKind = "walljump";
        else if (lastContact !== "air") airKind = "jump";
        else if (i.airJumpsLeft < lastAirJumps) {
          airKind = "double";
          airTime = 0;
        }
        if (lastContact !== "air") airTime = 0;
        airTime += dt;
      }
      if (i.contact === "ground" && lastContact === "air") landTime = 0.21;
      lastContact = i.contact;
      lastAirJumps = i.contact === "air" ? i.airJumpsLeft : Infinity;

      // The motion, as the lab's stepGame chooses it.
      if (i.climb !== null) setMode("climb");
      else if (i.contact === "ledge") setMode("hang");
      else if (i.contact === "wall") setMode("wallslide");
      else if (i.contact === "air") {
        if (i.dropping && was === "ground") setMode("drop");
        else if (!(mode === "drop" && modeTime < 0.3)) setMode(airKind);
      } else if (i.locomotion === "slide") setMode("slide");
      else if (i.posture === "crouch") setMode(v > 0.2 ? "crouchwalk" : "crouch");
      else if (landTime > 0) setMode("jump");
      else if (v > 0.2) setMode(v > 4.4 ? "sprint" : v > 2.25 ? "run" : i.carrying ? "carry" : "walk");
      else setMode("idle");
      idleTime = mode === "idle" ? idleTime + dt : 0;
      const gait = isGait(mode) ? GAITS[mode] : GAITS.walk;
      // The gait phase by distance travelled, in drawn metres: his feet keep to the page.
      if (i.contact === "ground") phase = mod(phase + (Math.abs(i.vx) * JAY_M_PER_PX * dt) / gait.stride);

      // The pose: a landing plays the jump's last keys; gaits blend by speed.
      let p0 = landTime > 0 && mode === "jump" && i.contact === "ground" ? { id: "jump" as MotionId, u: 0.79 + 0.21 * (1 - landTime / 0.21) } : plan(i);
      let p: Pose;
      if (p0.id === "walk") {
        const gaitPose = movement.pose("walk", p0.u, time, STRENGTH);
        p = v < 0.65 ? worldBlend(movement.pose("idle", mod(time / 4.8), time, STRENGTH), gaitPose, smooth(v / 0.65)) : gaitPose;
      } else if (p0.id === "run" || p0.id === "sprint") {
        const rig = movement.rig;
        const rs = rig.sourceSpeed;
        const src = v < GAITS.walk.speed ? (rs.walk * v) / GAITS.walk.speed : v < GAITS.run.speed ? lerp(rs.walk, rs.run, (v - GAITS.walk.speed) / (GAITS.run.speed - GAITS.walk.speed)) : lerp(rs.run, rs.sprint, clamp((v - GAITS.run.speed) / (GAITS.sprint.speed - GAITS.run.speed)));
        p = rig.fk(rig.locomotion(src, p0.u, time));
      } else p = movement.pose(p0.id, p0.u, time, STRENGTH);
      if (i.carrying && p0.id !== "carry") p = movement.holdProp(p);

      // The lab's presenter: a short cross-fade at each change, then the world pass on the result.
      const facing = i.contact === "wall" || i.contact === "ledge" ? (i.side === 0 ? i.facing : i.side) : i.facing;
      const next = `${mode}:${facing}`;
      if (next !== key) {
        from = last ? (Object.fromEntries(JOINTS.map((n) => [n, [last![n][0], last![n][1], last![n][2] * (lastFacing === facing ? 1 : -1)] as Vec3])) as Pose) : null;
        elapsed = 0;
        key = next;
        lastFacing = facing;
      }
      elapsed += dt;
      const duration = mode === "hang" || mode === "wallslide" ? 0.035 : landTime > 0 ? 0.045 : i.contact === "ground" ? 0.1 : 0.065;
      if (from && elapsed < duration) p = worldBlend(from, p, smooth(elapsed / duration));
      else from = null;
      // Hanging or climbing, the lab grips where it always does; his drawn feet move so his hands meet the corner.
      const gripping = (p0.id === "hang" || p0.id === "climb") && i.ledge !== null;
      const offset = gripping && i.ledge ? { x: (i.ledge.dx - LAB_GRIP.z / JAY_M_PER_PX) * facing, y: -(i.ledge.dy - LAB_GRIP.top / JAY_M_PER_PX) } : { x: 0, y: 0 };
      const world: Surroundings = {
        ground: i.contact === "ground",
        ledge: gripping ? LAB_GRIP : null,
        wallZ: i.contact === "wall" ? 0.3 : null,
        floorBelow: null,
      };
      p = movement.contacts(p, p0.id, p0.u, world);
      last = p;
      p0 = { id: p0.id, u: p0.u };
      return { pose: p, facing, motion: p0.id, offset };
    },
  };
};
