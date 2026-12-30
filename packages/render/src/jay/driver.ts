// Drives Jay's motions from the sim's wizard, each drawn frame: which motion, how far through
// it, the gait phase by distance travelled, and the lab's short cross-fades at changes (ported
// from the movement lab 03.1's posePlan / desiredPose / presenter). Presentation memory only:
// nothing here feeds back into the sim. Pure: time arrives as dt.
import { portalKickPose, footHeight, GAITS, isGait, leanUpper, shiftFoot, sinkBody, tiltHead, worldBlend, type MotionId, type Movement, type Surroundings } from "./motion.js";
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
  /** Walking into a body that gives way slowly or not at all (P2 B3): he leans into it. */
  pushing?: boolean;
  /** What he carries, 0 (up to his push limit) to 1 (at his carry limit): he leans into it as into a push (ADR-029 point 10). */
  load?: number;
  airJumpsLeft: number;
  /** Dropping through a platform. */
  dropping: boolean;
  /** The drawn climb's progress, 0 to 1, or null when not climbing. */
  climb: number | null;
  /** Hanging or climbing: the ledge's corner from his feet (px; dx toward his side, dy up). */
  ledge: { dx: number; dy: number } | null;
  /**
   * The world under him: the surface under a point dx px across from his feet (+ right), as px
   * below his feet (negative above), or null for none near. Absent: flat ground everywhere.
   */
  floor?: ((dx: number) => number | null) | null;
  /** Presentation of a portal or physical strike, in screen px relative to his feet. */
  kick?: { dx: number; dy: number; facing: -1 | 1; progress: number; spark?: boolean } | null;
  /** What he looks at, px from his feet (screen axes, y down), or null. */
  look?: { dx: number; dy: number } | null;
  /** His box's width, px: a wall he's on is half of it from his feet. */
  width?: number;
};

/** The game's speeds, which the lab's gait speeds map onto. */
export type JaySpeeds = { walkSpeed: number; runSpeed: number; sprintSpeed: number; jumpSpeed: number; maxFallSpeed: number };

/** His drawn height, hat tip to slippers, px (the owner's call). The box the sim moves is only his feet. */
export const JAY_HEIGHT_PX = 220;
/** Lab metres per visible foot displacement (the profile rig calibration). */
// The profile's 275-unit leg is shorter than the reference skeleton relative to its hat.
// Calibrate world distances to the visible leg, not to hat-tip height.
export const JAY_M_PER_PX = 1 / 59.63371297830672;
export const JAY_GRIP_PX = { x: 28, y: 150 } as const;
/** Stable hand socket above the feet for carried props (also used by the prop controller). */
export const JAY_CARRY_PX = 100;
/** His drawn body over a box the sim moves (his feet): as wide, JAY_HEIGHT_PX tall, on the same feet. */
export const jayBody = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x, y: b.y + b.h - JAY_HEIGHT_PX, w: b.w, h: JAY_HEIGHT_PX });
/** Where the lab's hang grips, m from his feet: forward and up. */
const LAB_GRIP = { z: 0.47, top: 1.57 } as const;
/** How far a planted foot steps down (past an edge, into a hole) or up (a tilted prop), m. */
const STEP_DOWN = 0.3;
const STEP_UP = 0.12;
/** Lean per px/s² of forward acceleration, rad (a full start leans him 0.2 rad), and the most. */
const LEAN_PER_ACCEL = 1 / 12000;
const LEAN_MAX = 0.22;
/**
 * Pushing, he leans into it, rad, eased in and out over PUSH_TAU, s. His lean from acceleration
 * gives way to it: the solver touches a body he pushes only every other step, so his speed
 * flickers between the push's and his own, and read as acceleration that held him leaning back
 * the whole push, 2–6° (the owner's "zombie lean", 2026-12-30).
 */
const PUSH_LEAN = 0.14;
const PUSH_TAU = 0.1;
/** The landing spring: stiffness (rad/s) and the sink speed of a landing at full fall speed, m/s. */
const LAND_OMEGA = 14;
const LAND_SINK = 3.6;
/** Smoothing times, s: acceleration as felt, and the head's turn. */
const ACCEL_TAU = 0.12;
const HEAD_TAU = 0.12;
/** The head's return to level is slower than its turn, so passing what he looked at never snaps it, s. */
const HEAD_RETURN_TAU = 0.3;
/** How far ahead what he looks at must be: from nothing at the near distance to his full turn at the far one, m. */
const LOOK_NEAR = 0.15;
const LOOK_FAR = 0.45;
/** The run's clip carries his chin up (-0.08 rad at full strength); in game half of it is let down (owner, 2026-12-29). */
const RUN_CHIN_DOWN = 0.04;

/** How fast the speed his gait reads falls after his own, s. */
const GAIT_FALL_TAU = 0.1;

/**
 * A posed frame; `offset` moves his drawn feet off the box's (px, screen axes): hanging, his hands
 * are on the corner. `lean` is how far he leans with his acceleration, rad (+ forward).
 */
/** `phase`: how far into its motion he is, 0 to 1 (a gait's stride, a jump's arc; the lab's flags). */
export type JayFrame = { pose: Pose; facing: -1 | 1; motion: MotionId | "kick"; phase: number; offset: { x: number; y: number }; lean: number };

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
  // The last cross-faded pose, before the world passes: a cross-fade starts from it, so the head's
  // turn, the lean and the steps are applied once a frame and never baked into the next blend.
  let last: Pose | null = null;
  let from: Pose | null = null;
  let elapsed = 0;
  let key = "";
  let lastFacing: -1 | 1 = 1;
  // The world passes' memory: felt acceleration, the landing spring, the head's turn.
  let lastVx: number | null = null;
  let lastVy = 0;
  let accel = 0;
  let push = 0;
  let landDur = 0.21;
  let sink = 0;
  let sinkV = 0;
  let head = 0;
  const stepOffset = { l: 0, r: 0 };
  // The speed his gait reads (ADR-029 decision 6, amended: presentation only): it rises with
  // his speed at once and falls with GAIT_FALL_TAU, so a one-step dip (a push's contact
  // reports only on the steps he moves) doesn't drop him into a slower gait for a frame.
  let gaitSpeed = 0;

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
      time = phase = 0;
      mode = "idle";
      lastFacing = 1;
      airKind = "jump";
      landDur = 0.21;
      stepOffset.l = stepOffset.r = 0;
      key = "";
      elapsed = 0;
      landTime = airTime = idleTime = modeTime = 0;
      lastContact = "ground";
      lastAirJumps = Infinity;
      lastVx = null;
      lastVy = accel = sink = sinkV = head = 0;
    },
    step(i: JayInput, dtIn: number): JayFrame {
      const dt = Math.max(0, Math.min(0.1, dtIn));
      time += dt;
      modeTime += dt;
      landTime = Math.max(0, landTime - dt);
      const raw = Math.abs(i.vx);
      gaitSpeed = i.contact === "ground" ? Math.max(raw, gaitSpeed + (raw - gaitSpeed) * (1 - Math.exp(-dt / GAIT_FALL_TAU))) : raw;
      const v = labSpeed(gaitSpeed);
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
      if (i.contact === "ground" && lastContact === "air") {
        // A landing as hard as the fall: a longer settle and a deeper sink at full fall speed.
        const impact = clamp(lastVy / speeds().maxFallSpeed);
        landDur = landTime = 0.08 + 0.13 * impact;
        sinkV = Math.min(sinkV, -LAND_SINK * impact);
      }
      lastVy = i.vy;
      // Acceleration as he feels it (smoothed): the lean.
      if (dt > 0) {
        const raw = lastVx === null ? 0 : (i.vx - lastVx) / dt;
        accel += (raw - accel) * (1 - Math.exp(-dt / ACCEL_TAU));
      }
      lastVx = i.vx;
      // The landing spring, critically damped, in small steps.
      for (let left = dt; left > 1e-9; left -= 1 / 240) {
        const h = Math.min(left, 1 / 240);
        sinkV += (-LAND_OMEGA * LAND_OMEGA * sink - 2 * LAND_OMEGA * sinkV) * h;
        sink += sinkV * h;
      }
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
      else if (landTime > 0 && v <= 0.2) setMode("jump");
      else if (v > 0.2) setMode(v > 4.4 ? "sprint" : v > 2.25 ? "run" : i.carrying ? "carry" : "walk");
      else setMode("idle");
      idleTime = mode === "idle" ? idleTime + dt : 0;
      const gait = isGait(mode) ? GAITS[mode] : GAITS.walk;
      // The gait phase by distance travelled, in drawn metres: his feet keep to the page.
      if (i.contact === "ground") phase = mod(phase + (Math.abs(i.vx) * JAY_M_PER_PX * dt) / gait.stride);

      // The pose: a landing plays the jump's last keys; gaits blend by speed.
      let p0 = landTime > 0 && mode === "jump" && i.contact === "ground" ? { id: "jump" as MotionId, u: 0.79 + 0.21 * (1 - landTime / landDur) } : plan(i);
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
      const kick = i.contact === "ground" && i.climb === null ? i.kick : null;
      const facing = kick ? kick.facing : i.contact === "wall" || i.contact === "ledge" || i.climb !== null ? (i.side === 0 ? i.facing : i.side) : i.contact === "ground" && Math.abs(i.vx) > 10 ? (i.vx > 0 ? 1 : -1) : i.facing;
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
      last = movement.copy(p);
      // Hanging or climbing, the lab grips where it always does; his drawn feet move so his hands meet the corner.
      const gripping = (p0.id === "hang" || p0.id === "climb") && i.ledge !== null;
      const mantle = i.climb === null ? 0 : smooth(i.climb);
      // Release the hanging root progressively toward the actual standing position.
      const offset = gripping && i.ledge ? {
        x: (i.ledge.dx - JAY_GRIP_PX.x) * facing * (1 - mantle),
        y: (JAY_GRIP_PX.y - i.ledge.dy) * (1 - mantle),
      } : { x: 0, y: 0 };
      // The world under him, in lab metres up from his feet at a forward distance z.
      const floorAt = (z: number): number | null => {
        const h = i.floor?.((z / JAY_M_PER_PX) * facing);
        return h === null || h === undefined ? null : -h * JAY_M_PER_PX;
      };
      const below = i.contact === "air" ? floorAt(0) : null;
      const world: Surroundings = {
        ground: i.contact === "ground",
        ledge: gripping ? (i.climb === null ? LAB_GRIP : {
          // Once the root has risen, the ledge is no longer above the wizard.
          z: lerp(LAB_GRIP.z, -LAB_GRIP.z, mantle),
          top: LAB_GRIP.top * (1 - mantle),
        }) : null,
        wallZ: i.contact === "wall" ? (i.width === undefined ? 0.3 : (i.width / 2 + 2) * JAY_M_PER_PX) : null,
        floorBelow: below,
      };
      p = movement.contacts(p, p0.id, p0.u, world);
      if (i.climb !== null && i.climb > 0.88) {
        p = worldBlend(p, movement.contacts(movement.pose("idle", 0, time, STRENGTH), "idle", 0, { ...world, ledge: null, ground: true }), smooth((i.climb - 0.88) / 0.12));
      }
      if (i.contact === "wall" && world.wallZ !== null) {
        for (const side of ["l", "r"] as const) {
          const toe = Math.max(p[`ball_${side}`][2], p[`ball_leaf_${side}`][2]);
          shiftFoot(p, side, 0, Math.min(0, world.wallZ - toe));
        }
      }
      const standing = i.contact === "ground" && i.climb === null;
      if (standing && i.floor) {
        // Each foot on what's under it: a step down past an edge or into a hole, up onto a tilted prop.
        const steps = (["l", "r"] as const).map((s) => {
          const g = floorAt(p[`ball_${s}`][2]);
          const h = footHeight(p, s);
          const to = g === null ? -STEP_DOWN : clamp(g, -STEP_DOWN, STEP_UP);
          const stance = 1 - smooth((h - 0.015) / 0.09);
          const target = to < 0 ? to * stance : Math.max(0, to - h);
          // Continuous weights and a short filter prevent flicker at line ends and heel strike.
          stepOffset[s] += (target - stepOffset[s]) * (1 - Math.exp(-dt / 0.035));
          return { s, dy: Math.max(0, stepOffset[s]) + Math.min(0, stepOffset[s]) * stance };
        });
        const lowest = Math.min(0, ...steps.map((t) => t.dy));
        sinkBody(p, lowest / 2);
        for (const t of steps) shiftFoot(p, t.s, t.dy);
      } else {
        stepOffset.l = stepOffset.r = 0;
      }
      if (below !== null && below < 0 && i.vy > 0 && !i.dropping) {
        // Falling toward a surface: his legs reach for it.
        const k = smooth(1 + below / 0.6) * smooth(i.vy / (0.35 * speeds().maxFallSpeed));
        for (const s of ["l", "r"] as const) {
          const h = footHeight(p, s);
          if (h > below) shiftFoot(p, s, (below - h) * 0.8 * k);
        }
      }
      if (standing && sink < -1e-4) sinkBody(p, sink);
      // Lean into a start, back from a stop; less in the air, none on a wall or a ledge.
      const leanTo = i.contact === "ground" ? Math.max(i.pushing === true ? 1 : 0, clamp(i.load ?? 0, 0, 1)) : 0;
      push += (leanTo - push) * (1 - Math.exp(-dt / PUSH_TAU));
      const lean = clamp((facing * accel * LEAN_PER_ACCEL) / LEAN_MAX, -1, 1) * LEAN_MAX * (1 - push) + PUSH_LEAN * push;
      const leaning = i.contact === "ground" ? lean : i.contact === "air" ? 0.35 * lean : 0;
      leanUpper(p, leaning);
      // His head turns up or down toward what he looks at, when it's ahead of him.
      let want = 0;
      if (i.look) {
        const neck = p.neck_01;
        const dz = i.look.dx * facing * JAY_M_PER_PX - neck[2];
        const dy = -i.look.dy * JAY_M_PER_PX - neck[1];
        // A weight, not a switch: walking over a row of props, each one fades out as he reaches it.
        const k = smooth((dz - LOOK_NEAR) / (LOOK_FAR - LOOK_NEAR));
        if (k > 0) want = k * clamp(-0.55 * Math.atan2(dy, Math.max(dz, LOOK_NEAR)), -0.4, 0.35);
      }
      const returning = Math.abs(want) < Math.abs(head);
      head += (want - head) * (1 - Math.exp(-dt / (returning ? HEAD_RETURN_TAU : HEAD_TAU)));
      tiltHead(p, head + (p0.id === "run" ? RUN_CHIN_DOWN * STRENGTH : 0));
      p0 = { id: p0.id, u: p0.u };
      const posed = kick ? portalKickPose(p, kick.progress, {
        z: kick.dx * facing * JAY_M_PER_PX,
        y: -kick.dy * JAY_M_PER_PX,
      }, i.carrying) : p;
      return { pose: posed, facing, motion: kick ? "kick" : p0.id, phase: kick ? kick.progress : p0.u, offset, lean: leaning };
    },
  };
};
