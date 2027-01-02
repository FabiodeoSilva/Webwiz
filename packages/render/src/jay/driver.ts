// Drives Jay's motions from the sim's wizard, each drawn frame: which motion, how far through
// it, the gait phase by distance travelled, and the lab's short cross-fades at changes (ported
// from the movement lab 03.1's posePlan / desiredPose / presenter). Presentation memory only:
// nothing here feeds back into the sim. Pure: time arrives as dt.
import { makeFabric, type FabricState } from "./fabric.js";
import { heelLength, walkStride, walkFoot, makeWalk, type WalkSettings } from "./walk.js";
import { blendSteps, portalKickPose, pinFeet, footHeight, GAITS, isGait, leanUpper, shiftFoot, sinkBody, tiltHead, worldBlend, type MotionId, type Movement, type Surroundings } from "./motion.js";
import { clamp, lerp, mod, smooth, JOINTS, type Pose, type Vec3 } from "./skeleton.js";

/** What the driver reads from the sim each drawn frame (px, px/s, y down). */
export type JayInput = {
  contact: "ground" | "wall" | "ledge" | "air";
  /** The wall's or ledge's side; 0 otherwise. */
  side: -1 | 0 | 1;
  /** Ambient air velocity, positive to screen right in px/s. */
  wind?: number;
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
/** The landing spring: stiffness (rad/s) and the sink speed of a landing at full fall speed, m/s. */
const LAND_OMEGA = 14;
const LAND_SINK = 3.6;
/** Smoothing times, s: acceleration as felt, and the head's turn. */
const ACCEL_TAU = 0.12;
const HEAD_TAU = 0.12;

/**
 * A posed frame; `offset` moves his drawn feet off the box's (px, screen axes): hanging, his hands
 * are on the corner. `lean` is how far he leans with his acceleration, rad (+ forward).
 */
/** `phase`: how far into its motion he is, 0 to 1 (a gait's stride, a jump's arc; the lab's flags). */
export type JayFrame = { wind?: number; fabric: FabricState; pose: Pose; facing: -1 | 1; motion: MotionId | "kick"; phase: number; offset: { x: number; y: number }; slopes: { l: number; r: number }; lean: number };

/** His rest pose, standing: the measure every drawn angle is taken from. */
export const jayRest = (movement: Movement): Pose =>
  movement.contacts(movement.pose("idle", 0, 0, 0.75), "idle", 0, { ground: true, ledge: null, wallZ: null, floorBelow: null });

export const createJayDriver = (movement: Movement, speeds: () => JaySpeeds, walkSettings: WalkSettings = {}) => {
  const fabric = makeFabric();
  const walk = makeWalk(movement.rig);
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
  // The world passes' memory: felt acceleration, the landing spring, the head's turn.
  let lastVx: number | null = null;
  let lastVy = 0;
  let accel = 0;
  let landDur = 0.21;
  let sink = 0;
  let sinkV = 0;
  let head = 0;
  // Stationary landings hold each foot from its first supported frame.
  // Store forward distance only. The contact solver still owns height.
  const restPins: Partial<Record<"l" | "r", number>> = {};
  const release = () => { delete restPins.l; delete restPins.r; };
  const stepOffset = { l: 0, r: 0 };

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
      fabric.reset();
      last = from = null;
      time = phase = 0;
      mode = "idle";
      lastFacing = 1;
      airKind = "jump";
      landDur = 0.21;
      release();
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
      if (i.contact === "ground") phase = mod(phase + (Math.abs(i.vx) * JAY_M_PER_PX * dt) / (mode === "walk" ? walkStride(walkSettings) : gait.stride));

      // The pose: a landing plays the jump's last keys; gaits blend by speed.
      let p0 = landTime > 0 && mode === "jump" && i.contact === "ground" ? { id: "jump" as MotionId, u: 0.79 + 0.21 * (1 - landTime / landDur) } : plan(i);
      let p: Pose;
      if (p0.id === "walk") {
        const gaitPose = walk(p0.u, walkSettings, v / GAITS.walk.speed, time);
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
        if (lastFacing !== facing) release();
        lastFacing = facing;
      }
      elapsed += dt;
      const duration = mode === "hang" || mode === "wallslide" ? 0.035 : landTime > 0 ? 0.085
        : mode === "crouch" || mode === "crouchwalk" ? 0.16 : i.contact === "ground" ? 0.1 : 0.105;
      if (from && elapsed < duration) p = worldBlend(from, p, smooth(elapsed / duration));
      else from = null;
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
      // V4 already solved the heel and toe contacts. Running the legacy
      // ball-only solver here would overwrite the new ankle trajectories.
      if (p0.id !== "walk") p = movement.contacts(p, p0.id, p0.u, world);
      if (from && (p0.id === "run" || p0.id === "sprint" || p0.id === "crouchwalk")) {
        blendSteps(p, from, smooth(elapsed / duration));
      }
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
      const slopes = { l: 0, r: 0 };
      if (standing && Math.abs(i.vx) < 0.5 && (mode === "idle" || mode === "jump" || mode === "crouch")) {
        const pins = [];
        for (const side of ["l", "r"] as const) {
          if (footHeight(p, side) > 0.02 && restPins[side] === undefined) continue;
          const z = restPins[side] ??= p[`ball_${side}`][2];
          pins.push({ side, y: 0, z });
        }
        pinFeet(p, pins);
      } else release();
      if (standing && i.floor) {
        // Each foot on what's under it: a step down past an edge or into a hole, up onto a tilted prop.
        const steps = (["l", "r"] as const).map((s) => {
          const g = floorAt(p[`ball_${s}`][2]);
          const h = footHeight(p, s) - (p0.id === "walk" ? heelLength * Math.sin(walkFoot(p0.u, s).heel) : 0);
          // Fit the sole to a continuous grade. Reject ledges and holes.
          const z = p[`ball_${s}`][2], radius = 7 * JAY_M_PER_PX;
          const rear = floorAt(z - radius), front = floorAt(z + radius);
          if (g !== null && rear !== null && front !== null &&
              Math.abs(rear + front - 2 * g) < 0.025) {
            slopes[s] = clamp((rear - front) / (2 * radius), -0.55, 0.55) * (1 - smooth(h / 0.13));
          }
          const to = g === null ? -STEP_DOWN : clamp(g, -STEP_DOWN, STEP_UP);
          const stance = 1 - smooth((h - 0.015) / 0.09);
          const target = to < 0 ? to * stance : Math.max(0, to - h);
          // Continuous weights and a short filter prevent flicker at line ends and heel strike.
          stepOffset[s] += (target - stepOffset[s]) * (1 - Math.exp(-dt / 0.035));
          // Track a planted shoe without the swing filter's one-frame lag.
          const filtered = Math.max(0, stepOffset[s]) + Math.min(0, stepOffset[s]) * stance;
          return { s, dy: g === null ? filtered : lerp(filtered, target, stance) };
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
      const lean = clamp((facing * accel * LEAN_PER_ACCEL) / LEAN_MAX, -1, 1) * LEAN_MAX;
      const leaning = i.contact === "ground" ? lean : i.contact === "air" ? 0.35 * lean : 0;
      leanUpper(p, leaning);
      // His head turns up or down toward what he looks at, when it's ahead of him.
      let want = 0;
      if (i.look) {
        const neck = p.neck_01;
        const dz = i.look.dx * facing * JAY_M_PER_PX - neck[2];
        const dy = -i.look.dy * JAY_M_PER_PX - neck[1];
        if (dz > 0.15) want = clamp(-0.55 * Math.atan2(dy, dz), -0.4, 0.35);
      }
      head += (want - head) * (1 - Math.exp(-dt / HEAD_TAU));
      tiltHead(p, head + (mode === "run" || mode === "sprint" ? 0.03 : 0));
      last = p;
      p0 = { id: p0.id, u: p0.u };
      const posed = kick ? portalKickPose(p, kick.progress, {
        z: kick.dx * facing * JAY_M_PER_PX,
        y: -kick.dy * JAY_M_PER_PX,
      }, i.carrying) : p;
      const angle = (a: Vec3, b: Vec3) => Math.atan2(a[2] - b[2], a[1] - b[1]);
      const limb = (s: "l" | "r") => ({
        thigh: angle(posed[`thigh_${s}`], posed[`calf_${s}`]),
        arm: angle(posed[`lowerarm_${s}`], posed[`hand_${s}`]),
      });
      // A brief crosswind on the simulation clock, alternating directions.
      // Explicit wind (including zero) always wins. It cannot move the box.
      const gustTime = (time + 18) % 27;
      const gust = gustTime < 1.18 ? 590 * Math.sin(Math.PI * gustTime / 1.18) ** 2 : 0;
      const wind = i.wind ?? (-35 + 32 * Math.sin(time * 1.47) + 24 * Math.sin(time * 2.53)
        + (Math.floor((time + 18) / 27) % 2 ? -gust : gust));
      const cloth = fabric.step({ vx: i.vx, vy: i.vy, wind, facing, sides: [limb("l"), limb("r")] }, dt);
      return { wind, fabric: cloth, pose: posed, facing, motion: kick ? "kick" : p0.id, phase: kick ? kick.progress : p0.u, offset, slopes, lean: leaning };
    },
  };
};
