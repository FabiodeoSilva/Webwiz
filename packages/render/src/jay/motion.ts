// Jay's motions (ported from the movement lab 03.1's presentation layer): contact-corrected
// gaits, analytic two-bone IK with fixed bone lengths, foot planting and roll-through, and the
// authored poses for jumps, walls, ledges, climbs, crouches and slides. Presentation only:
// the sim owns position, velocity and contact; nothing here moves his box. Pure.
import { add, clamp, len, lerp, mix, mod, mul, smooth, sub, JOINTS, type Joint, type Pose, type Rig, type Side, type Vec3 } from "./skeleton.js";

const TAU = 2 * Math.PI;
type ArmJoint = `upperarm_${Side}` | `lowerarm_${Side}` | `hand_${Side}` | `middle_01_${Side}`;
type LegJoint = `thigh_${Side}` | `calf_${Side}` | `foot_${Side}` | `ball_${Side}` | `ball_leaf_${Side}`;
const armNames = (s: Side): ArmJoint[] => [`upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`, `middle_01_${s}`];
const legNames = (s: Side): LegJoint[] => [`thigh_${s}`, `calf_${s}`, `foot_${s}`, `ball_${s}`, `ball_leaf_${s}`];
const upperNames: Joint[] = ["spine_01", "spine_02", "spine_03", "neck_01", "Head", "head_leaf", "clavicle_l", "clavicle_r", ...armNames("l"), ...armNames("r")];
const copy = (p: Pose): Pose => Object.fromEntries(JOINTS.map((n) => [n, [...p[n]] as Vec3])) as Pose;

export const rotYZ = (p: Pose, center: Vec3, names: readonly Joint[], a: number): void => {
  const c = Math.cos(a);
  const s = Math.sin(a);
  const o: Vec3 = [...center];
  for (const n of names) {
    const [x, y, z] = sub(p[n], o);
    p[n] = add(o, [x, c * y - s * z, s * y + c * z]);
  }
};
export const translateAll = (p: Pose, dy: number, dz = 0): void => {
  for (const n of JOINTS) p[n] = add(p[n], [0, dy, dz]);
};
const CHAINS: Joint[][] = [
  ["pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head", "head_leaf"],
  ...(["l", "r"] as const).flatMap((s): Joint[][] => [["neck_01", `clavicle_${s}`, ...armNames(s)], ["pelvis", ...legNames(s)]]),
];
/** Blends two world poses, then restores every bone's length along its chain. */
export const worldBlend = (a: Pose, b: Pose, u: number): Pose => {
  const p = Object.fromEntries(JOINTS.map((n) => [n, mix(a[n], b[n], u)])) as Pose;
  for (const chain of CHAINS)
    for (let i = 1; i < chain.length; i++) {
      const parent = chain[i - 1] as Joint;
      const n = chain[i] as Joint;
      const v = sub(p[n], p[parent]);
      const d = Math.hypot(...v);
      if (d > 1e-8) p[n] = add(p[parent], mul(v, len(a[n], a[parent]) / d));
    }
  return p;
};
const envelope = (u: number, a = 0.18, b = 0.82): number => smooth(u / a) * smooth((1 - u) / (1 - b));

/** 3D two-bone analytic IK; the knee or elbow bends toward a pole. Segments keep their lengths. */
export const limb = (p: Pose, names: readonly Joint[], target: Vec3, pole: Vec3, strength = 1, footPitch: number | null = null): void => {
  const [root, mid, end, ...tail] = names as [Joint, Joint, Joint, ...Joint[]];
  const A = p[root];
  const B = p[mid];
  const C = p[end];
  const L = len(A, B);
  const M = len(B, C);
  const desired = mix(C, target, clamp(strength));
  const v = sub(desired, A);
  const raw = Math.hypot(...v);
  const d = clamp(raw, Math.abs(L - M) + 0.0001, L + M - 0.0001);
  const dir = mul(v, 1 / (raw || 1));
  const D = add(A, mul(dir, d));
  let pol = sub(pole, A);
  pol = sub(pol, mul(dir, pol[0] * dir[0] + pol[1] * dir[1] + pol[2] * dir[2]));
  if (Math.hypot(...pol) < 1e-6) pol = [1, 0, 0];
  pol = mul(pol, 1 / (Math.hypot(...pol) || 1));
  const along = (L * L - M * M + d * d) / (2 * d);
  const bend = Math.sqrt(Math.max(0, L * L - along * along));
  p[mid] = add(A, add(mul(dir, along), mul(pol, bend)));
  p[end] = D;
  const [t0, t1] = tail;
  if (footPitch !== null && t0 && t1 && tail.length === 2) {
    const l1 = len(C, p[t0]);
    const l2 = len(p[t0], p[t1]);
    p[t0] = add(D, [0, -l1 * Math.sin(footPitch), l1 * Math.cos(footPitch)]);
    p[t1] = add(p[t0], [0, -l2 * Math.sin(footPitch), l2 * Math.cos(footPitch)]);
  } else for (const n of tail) p[n] = add(D, sub(p[n], C));
};
const arm = (p: Pose, s: Side, y: number, z: number, k = 1, x: number | null = null, poleZ = -0.45): void => {
  const a = p[`upperarm_${s}`];
  limb(p, armNames(s), [x ?? a[0], y, z], [a[0], a[1] - 0.65, a[2] + poleZ], k);
};
const leg = (p: Pose, s: Side, y: number, z: number, k = 1, pitch = 0.45, x: number | null = null): void => {
  const a = p[`thigh_${s}`];
  limb(p, legNames(s), [x ?? a[0], y, z], [a[0], a[1] - 0.15, a[2] + 0.9], k, pitch);
};
const grounded = (p: Pose): number => Math.min(p.ball_l[1], p.ball_leaf_l[1], p.ball_r[1], p.ball_leaf_r[1]);
const footGround = (p: Pose): void => translateAll(p, -grounded(p));
export const footHeight = (p: Pose, s: Side): number => Math.min(p[`ball_${s}`][1], p[`ball_leaf_${s}`][1]);
/** Fixed-length contact solver: the ball is the planted point; the toe lies flat. */
const exactFoot = (p: Pose, s: Side, y: number, z: number, pitch = 0.48): number => {
  const [hip, , ankle, ball, toe] = legNames(s) as [LegJoint, LegJoint, LegJoint, LegJoint, LegJoint];
  const A = p[hip];
  const C = p[ankle];
  const b = len(C, p[ball]);
  const leaf = len(p[ball], p[toe]);
  const T: Vec3 = [p[ball][0], y + b * Math.sin(pitch), z - b * Math.cos(pitch)];
  limb(p, legNames(s), T, [A[0], A[1] - 0.17, A[2] + 0.85], 1);
  p[ball] = add(p[ankle], [0, -b * Math.sin(pitch), b * Math.cos(pitch)]);
  p[toe] = add(p[ball], [0, 0, leaf]);
  return len(p[ball], [T[0], y, z]);
};
// In a side view a wrist goal can pass directly over the elbow pole.
// For unoccupied hands rotate the links instead, keeping both lengths and
// a consistent elbow bend. Positive swing points towards Jay's back.
const swingArm = (p: Pose, s: Side, swing: number, bend: number, weight = 1): void => {
  const [a, b, c, finger] = armNames(s) as [ArmJoint, ArmJoint, ArmJoint, ArmJoint];
  const link = (root: Vec3, end: Vec3, degrees: number): Vec3 => {
    const v = sub(end, root);
    const angle = Math.atan2(-v[2], -v[1]);
    const delta = degrees * TAU / 360 - angle;
    const theta = angle + weight * Math.atan2(Math.sin(delta), Math.cos(delta));
    const x = lerp(v[0], (s === "l" ? 1 : -1) * .025, weight);
    const r = Math.sqrt(Math.max(0, len(root, end) ** 2 - x*x));
    return [x, -r * Math.cos(theta), -r * Math.sin(theta)];
  };
  const upper = link(p[a], p[b], swing);
  const lower = link(p[b], p[c], swing - bend);
  const tip = link(p[c], p[finger], swing - bend + 8);
  p[b] = add(p[a], upper);
  p[c] = add(p[b], lower);
  p[finger] = add(p[c], tip);
};

/**
 * A portal kick is a presentation action, not a controller move or damage event. Its timing, ms
 * (chamber, contact, commit, done), is shared with the interaction controller and is sim's
 * KICK_TIMING (render has no runtime package imports; a test in the extension holds them equal).
 */
export const PORTAL_KICK = { windup: 65, contact: 100, commit: 140, total: 260 } as const;

/** One planted support foot, chamber, rapid extension, hold, and recovery.
 * Target is in reference metres relative to the feet, forward and up.
 * The base pose remains untouched so the action cannot pollute the locomotion blend. */
export const portalKickPose = (base: Pose, progress: number, goal: { z: number; y: number }, carrying: boolean): Pose => {
  const t = clamp(progress) * PORTAL_KICK.total;
  if (t <= 0 || t >= PORTAL_KICK.total) return base;
  const p = copy(base);
  const windup = smooth(t / PORTAL_KICK.windup);
  const extend = smooth((t - PORTAL_KICK.windup) / (PORTAL_KICK.contact - PORTAL_KICK.windup));
  const recover = smooth((t - PORTAL_KICK.commit) / (PORTAL_KICK.total - PORTAL_KICK.commit));
  const amount = windup * (1 - recover);
  const z0 = base.ball_l[2];
  const y0 = footHeight(base, "l");
  // Chamber behind and above the target, then extend in a single continuous arc.
  const z = lerp(lerp(z0, -0.18, windup), goal.z, extend);
  const y = lerp(lerp(y0, 0.28, windup), goal.y, extend);
  const pitch = lerp(lerp(0.48, 0.95, windup), 0.48, extend);
  sinkBody(p, -0.06 * amount);
  exactFoot(p, "r", lerp(footHeight(base, "r"), Math.min(0, footHeight(base, "r")), amount), base.ball_r[2]);
  exactFoot(p, "l", lerp(y, y0, recover), lerp(z, z0, recover), lerp(pitch, 0.48, recover));
  leanUpper(p, lerp(-0.18, 0.14, extend) * amount);
  // Counterbalance through the strike instead of snapping both wrists
  // to new IK goals during the 35 ms extension.
  const guard = smooth(t / PORTAL_KICK.contact) * (1 - recover);
  if (!carrying) swingArm(p, "l", 62, 47, guard);
  swingArm(p, "r", -27, 72, guard);
  // The final few frames ease to the original pose, including the exact foot angles.
  return recover > 0.75 ? worldBlend(p, base, smooth((recover - 0.75) / 0.25)) : p;
};

type Reach = { root: Joint; position: Vec3; length: number };
/** Moves the drawn joints (never the body) toward where every limb can reach its target. */
const fitReach = (p: Pose, targets: readonly Reach[], maxShift = 0.3): void => {
  let dy = 0;
  let dz = 0;
  for (let i = 0; i < 10; i++)
    for (const t of targets) {
      const a = p[t.root];
      const d = sub(t.position, a);
      const L = t.length - 0.002;
      const v = Math.hypot(...d);
      if (v > L) {
        const k = ((v - L) / v) * 0.82;
        const y = clamp(d[1] * k, -maxShift - dy, maxShift - dy);
        const z = clamp(d[2] * k, -maxShift - dz, maxShift - dz);
        translateAll(p, y, z);
        dy += y;
        dz += z;
      }
    }
};
const grip = (p: Pose, y: number, z: number, sides: readonly Side[] = ["l", "r"]): void => {
  const targets = sides.map((s): Reach => {
    const a = `upperarm_${s}` as const;
    const b = `lowerarm_${s}` as const;
    const c = `hand_${s}` as const;
    return { root: a, position: [p[a][0], y, z], length: len(p[a], p[b]) + len(p[b], p[c]) };
  });
  fitReach(p, targets, 0.34);
  for (const s of sides) arm(p, s, y, z, 1, p[`upperarm_${s}`][0]);
};
type Plant = { side: Side; y: number; z: number; pitch?: number };
export const pinFeet = (p: Pose, targets: readonly Plant[]): void => {
  const list = targets.map((t): Reach => {
    const [a, b, c, d] = legNames(t.side) as [LegJoint, LegJoint, LegJoint, LegJoint];
    const l = len(p[c], p[d]);
    return { root: a, position: [p[d][0], t.y + l * Math.sin(t.pitch ?? 0.48), t.z - l * Math.cos(t.pitch ?? 0.48)], length: len(p[a], p[b]) + len(p[b], p[c]) };
  });
  fitReach(p, list, 0.24);
  for (const t of targets) exactFoot(p, t.side, t.y, t.z, t.pitch);
};
/** Blend into a newly active gait in contact space. A world-pose
 * crossfade alone is overwritten when lockGait solves both ankles. */
export const blendSteps = (p: Pose, from: Pose, t: number): void => {
  for (const s of ["l", "r"] as const) {
    const prev = from[`ball_${s}`], ankle = from[`foot_${s}`];
    const ball = p[`ball_${s}`], next = p[`foot_${s}`];
    const a = Math.atan2(ankle[1]-prev[1], Math.abs(prev[2]-ankle[2]));
    const b = Math.atan2(next[1]-ball[1], ball[2]-next[2]);
    const y = Math.max(0, lerp(footHeight(from, s), footHeight(p, s), t));
    exactFoot(p, s, y, lerp(prev[2],ball[2],t), lerp(a,b,t));
  }
};

/** The pole a knee bends toward: forward, as the lab's legs do. */
const kneePole = (p: Pose, s: Side): Vec3 => {
  const A = p[`thigh_${s}`];
  return [A[0], A[1] - 0.17, A[2] + 0.85];
};
/** Moves one foot up (dy > 0) or down, keeping its angle: the leg bends or reaches, and stops short where it can't. */
export const shiftFoot = (p: Pose, s: Side, dy: number, dz = 0): void => {
  if (Math.abs(dy) + Math.abs(dz) < 1e-6) return;
  const C = p[`foot_${s}`];
  limb(p, legNames(s), [C[0], C[1] + dy, C[2] + dz], kneePole(p, s), 1);
};
/** Lowers his body (dy < 0) with his feet kept where they are: the knees take it. */
export const sinkBody = (p: Pose, dy: number): void => {
  if (Math.abs(dy) < 1e-6) return;
  const ankles = (["l", "r"] as const).map((s) => [s, [...p[`foot_${s}`]] as Vec3] as const);
  translateAll(p, dy);
  for (const [s, ankle] of ankles) limb(p, legNames(s), ankle, kneePole(p, s), 1);
};
/** Leans his upper body about the pelvis, rad (+ forward). */
export const leanUpper = (p: Pose, a: number): void => rotYZ(p, p.pelvis, upperNames, a);
/** Tilts his head about the neck, rad (+ down, − up). */
export const tiltHead = (p: Pose, a: number): void => rotYZ(p, p.neck_01, ["Head", "head_leaf"], a);
const clearFloor = (p: Pose, y = 0): void => {
  for (let i = 0; i < 2; i++) for (const s of ["l", "r"] as const) if (footHeight(p, s) < y - 1e-7) exactFoot(p, s, y, p[`ball_${s}`][2]);
  const deficit = y - grounded(p);
  if (deficit > 0) translateAll(p, deficit);
};

export const GAITS = {
  walk: { stride: 1.4, speed: 1.45, stance: { l: [0.1, 0.64], r: [0.6, 1.14] } },
  run: { stride: 3.05, speed: 3.75, stance: { l: [0, 0.235], r: [0.5, 0.735] } },
  sprint: { stride: 3.95, speed: 6.4, stance: { l: [0.11, 0.35], r: [0.67, 0.83] } },
  crouchwalk: { stride: 1.55, speed: 1.15, stance: { l: [0, 0.65], r: [0.58, 1.13] } },
  carry: { stride: 1.42, speed: 1.45, stance: { l: [0, 0.65], r: [0.5, 1.12] } },
} as const;
export type GaitId = keyof typeof GAITS;
export const isGait = (id: string): id is GaitId => id in GAITS;
// Continue the planted ball's world velocity through toe-off and contact.
// The cubic return adds one whole stride with zero endpoint derivatives.
// Use one smooth pitch curve throughout recovery, including the flight
// interval where the previous contact solver released the ankle abruptly.
export function strideFoot(name: "run" | "sprint", side: Side, phase: number) {
  const { stance, stride } = GAITS[name];
  const [start, end] = stance[side];
  const duration = end - start;
  const t = mod(phase - start);
  const u = clamp((t - duration) / (1 - duration));
  const fast = name === "sprint";
  if (!fast) {
    // Stay on the ball through push-off, tuck the heel behind the hip,
    // then send the shoe forward. Both endpoints have ground velocity.
    const drive = u * u * (1 - u) * (1 - u);
    const z = .116 + stride * (.5 * duration - t + smooth(u)) - 1.94 * drive * Math.sin(Math.PI * 2 * u);
    const y = .445 * smooth(u / .30) * smooth((1 - u) / .70)
      + .045 * smooth((u - .48) / .22) * smooth((1 - u) / .25);
    const pitch = .48 + .56 * smooth((t / duration - .45) / .55)
      + .48 * smooth(u / .29) - 1.25 * smooth((u - .29) / .53) + .21 * smooth((u - .82) / .18);
    return { side, y, z, pitch };
  }
  const center = .055;
  // Delay the passing foot so the two shoes read separately at strike.
  const swing = u - .74 * u*u * (1-u)*(1-u);
  const z = center + stride * (duration * .5 - t + smooth(swing))
    - .10 * smooth((u - .63) / .23) * smooth((1 - u) / .17);
  const y = .48 * smooth(u / .27) * smooth((1 - u) / .73)
    + .09 * smooth((u - .55) / .28) * smooth((1 - u) / .15);
  const release = smooth((t / duration - .47) / .53);
  const pitch = .48 + .49 * release + .57 * smooth(u / .32)
    - 1.25 * smooth((u - .32) / .49) + .19 * smooth((u - .81) / .19);
  return { side, y, z, pitch };
}

const ACTION_MARK = { throw: 0.46 } as const;
const ACTION_CONTACT = { throw: { z: 0.71, y: 1.355 } } as const;
const contactWindow = (name: GaitId, side: Side, u: number): { start: number; end: number; elapsed: number } | null => {
  const a = GAITS[name].stance[side];
  let t = u >= 0 && u < 1 ? u : mod(u);
  if (t < a[0] - 1e-9) t += 1;
  return t >= a[0] - 1e-9 && t <= a[1] + 1e-9 ? { start: a[0], end: a[1], elapsed: clamp(t - a[0], 0, a[1] - a[0]) } : null;
};

/** The motions the game plays (the lab's set, less the ones with no game action yet). */
export type MotionId = "idle" | GaitId | "brake" | "jump" | "double" | "wallslide" | "hang" | "walljump" | "climb" | "drop" | "crouch" | "slide" | "throw";

/** Where the world is, for the contact pass: his root (feet) is the origin. */
export type Surroundings = {
  /** On a surface (the feet planted at 0). */
  ground: boolean;
  /** A ledge being hung from or climbed: its edge (ahead, m) and top (above the root, m). */
  ledge: { z: number; top: number } | null;
  /** The wall's distance ahead (m), when on one. */
  wallZ: number | null;
  /** The surface below while in the air (negative m below the root), or null for none near. */
  floorBelow: number | null;
};

export type Movement = ReturnType<typeof makeMovement>;

export const makeMovement = (rig: Rig) => {
  const P = (n: string, u: number): Pose => rig.fk(rig.keyAt(n, clamp(u) * rig.duration(n)));
  const phase = (n: string, u: number): Pose => rig.fk(rig.phasePose(n, u));
  const idle = (t: number): Pose => P("idle", mod(t / rig.duration("idle")));

  // The reference walk has a small seam between its end and beginning: sample it periodically,
  // circular-filter the seam, interpolate a C1 curve, and keep every bone's rest length.
  const walkCount = 96;
  const walkReference = Array.from({ length: walkCount }, (_, i) => phase("walk", i / walkCount));
  const walks = walkReference.map((_, i) => {
    const out = {} as Pose;
    for (const n of JOINTS) {
      const sum: Vec3 = [0, 0, 0];
      const weights = [1, 4, 6, 4, 1];
      for (let j = -2; j <= 2; j++) for (let k = 0; k < 3; k++) sum[k] = (sum[k] as number) + ((walkReference[mod(i + j, walkCount)] as Pose)[n][k] as number) * ((weights[j + 2] as number) / 16);
      out[n] = sum;
    }
    return out;
  });
  const rest = walkReference[0] as Pose;
  const restLength = Object.fromEntries(CHAINS.flatMap((chain) => chain.slice(1).map((n, i) => [n, len(rest[chain[i] as Joint], rest[n])]))) as Record<Joint, number>;
  const cubicWalk = (u: number): Pose => {
    const x = mod(u) * walkCount;
    const i = Math.floor(x);
    const f = x - i;
    const a = walks[mod(i - 1, walkCount)] as Pose;
    const b = walks[i] as Pose;
    const c = walks[mod(i + 1, walkCount)] as Pose;
    const d = walks[mod(i + 2, walkCount)] as Pose;
    const cat = (A: number, B: number, C: number, D: number) => 0.5 * (2 * B + (-A + C) * f + (2 * A - 5 * B + 4 * C - D) * f * f + (-A + 3 * B - 3 * C + D) * f * f * f);
    const p = {} as Pose;
    for (const n of JOINTS) p[n] = [cat(a[n][0], b[n][0], c[n][0], d[n][0]), cat(a[n][1], b[n][1], c[n][1], d[n][1]), cat(a[n][2], b[n][2], c[n][2], d[n][2])];
    for (const chain of CHAINS)
      for (let k = 1; k < chain.length; k++) {
        const n = chain[k] as Joint;
        const parent = chain[k - 1] as Joint;
        const v = sub(p[n], p[parent]);
        p[n] = add(p[parent], mul(v, restLength[n] / Math.max(1e-9, Math.hypot(...v))));
      }
    return p;
  };
  // One continuous roll-through curve per foot: no switching solvers at contact edges.
  const walkFoot = Object.fromEntries(
    (["l", "r"] as const).map((side) => {
      const [a] = GAITS.walk.stance[side];
      const p = cubicWalk(a);
      const x = walks.reduce((sum, f) => sum + f[`ball_${side}`][0], 0) / walkCount;
      return [side, { z: p[`ball_${side}`][2] + 0.022, x, ball: restLength[`ball_${side}`], toe: restLength[`ball_leaf_${side}`] }];
    }),
  ) as Record<Side, { z: number; x: number; ball: number; toe: number }>;
  const walkTarget = (side: Side, u: number) => {
    const g = GAITS.walk;
    const d = walkFoot[side];
    const [start, end] = g.stance[side];
    const stance = end - start;
    let rel = mod(u - start);
    if (rel > 1 - 1e-9) rel = 0;
    let z = d.z - g.stride * rel;
    let y = 0;
    let pitch = 0.44;
    let swing = 0;
    if (rel <= stance) {
      // Flat support, then a heel rise before toe-off.
      const a = rel / stance;
      pitch = 0.44 - 0.09 * Math.sin(Math.PI * a) ** 2 + 0.91 * smooth((a - 0.62) / 0.38);
    } else {
      const q = (rel - stance) / (1 - stance);
      swing = q;
      // Blended cycloidal/eased swing: velocity matches the planted foot at both ends.
      const roll = smooth(q);
      const cycloid = q - Math.sin(TAU * q) / TAU;
      z += g.stride * lerp(cycloid, roll, 0.72);
      y = (side === "l" ? 0.155 : 0.158) * Math.sin(Math.PI * q) ** 1.45;
      pitch = lerp(1.35, 0.44, smooth(q)) - 0.12 * Math.sin(Math.PI * q) ** 2;
    }
    const ankle: Vec3 = [d.x, y + d.ball * Math.sin(pitch), z - d.ball * Math.cos(pitch)];
    return { side, ball: [d.x, y, z] as Vec3, ankle, toe: [d.x, y, z + d.toe] as Vec3, pitch, swing };
  };
  const softMin = (a: number, b: number, r = 0.018): number => {
    const h = Math.max(r - Math.abs(a - b), 0) / r;
    return Math.min(a, b) - h * h * r * 0.25;
  };
  const solveWalk = (p: Pose, u: number): Pose => {
    const goals = (["l", "r"] as const).map((side) => walkTarget(side, u));
    let dy = 0;
    for (const t of goals) {
      const a = p[`thigh_${t.side}`];
      const l = restLength[`calf_${t.side}`] + restLength[`foot_${t.side}`] - 0.018;
      const dx = t.ankle[0] - a[0];
      const dz = t.ankle[2] - a[2];
      const h = Math.sqrt(Math.max(0.004, l * l - dx * dx - dz * dz));
      // A free leg picks its heel up instead of dragging the whole body down.
      if (t.swing > 0) {
        const deficit = -softMin(0, t.ankle[1] + h - a[1], 0.01);
        const w = smooth(t.swing / 0.16) * smooth((1 - t.swing) / 0.16);
        const lift = Math.min(0.115, deficit) * w;
        t.ankle[1] += lift;
        t.ball[1] += lift;
        t.toe[1] += lift;
      }
      dy = softMin(dy, t.ankle[1] + h - a[1]);
    }
    translateAll(p, dy);
    for (const t of goals) {
      const [a, , c, d, e] = legNames(t.side) as [LegJoint, LegJoint, LegJoint, LegJoint, LegJoint];
      const A = p[a];
      limb(p, legNames(t.side), t.ankle, [A[0], A[1] - 0.17, A[2] + 0.85], 1);
      const delta = sub(p[c], t.ankle);
      p[d] = add(t.ball, delta);
      p[e] = add(t.toe, delta);
    }
    return p;
  };
  // Additive character performance: rigid rotations at joints.
  const personality = (p: Pose, id: MotionId, t: number, u: number, strength: number): Pose => {
    if (!strength) return p;
    const a = Math.sin(TAU * u);
    const b = Math.sin(TAU * 2 * u + 0.7);
    let lean = 0;
    let head = 0;
    if (id === "idle") {
      lean = 0.1 * Math.sin(t * 1.1) - 0.075;
      head = 0.21 * Math.sin(t * 1.25 + 0.4);
    }
    if (id === "walk" || id === "carry") {
      lean = -0.035 + 0.045 * b;
      head = 0.015 + 0.095 * a;
    }
    if (id === "run") {
      lean = 0.105 + 0.045 * b;
      head = -0.08 + 0.05 * a;
    }
    if (id === "sprint") {
      lean = 0.135 + 0.05 * b;
      head = -0.11;
    }
    if (id === "jump" || id === "double") head = -0.08 * Math.sin(Math.PI * u);
    if (id === "brake") {
      lean = -0.13 * Math.sin(Math.PI * u);
      head = 0.08 * Math.sin(Math.PI * u);
    }
    rotYZ(p, p.pelvis, upperNames, lean * strength);
    rotYZ(p, p.neck_01, ["Head", "head_leaf"], head * strength);
    if (id === "walk" || id === "run" || id === "sprint") {
      const k = id === "walk" ? 0.14 : id === "run" ? 0.095 : 0.075;
      rotYZ(p, p.upperarm_l, armNames("l").slice(1), k * (a + 0.45) * strength);
      rotYZ(p, p.lowerarm_r, armNames("r").slice(2), k * 0.8 * (-a - 0.35) * strength);
    }
    return p;
  };
  const wall = (p: Pose, hang = false, t = 0): Pose => {
    const h = hang ? 0.98 : 0.77;
    const wallZ = 0.47;
    translateAll(p, h - p.pelvis[1], -0.06 - p.pelvis[2]);
    rotYZ(p, p.pelvis, upperNames, hang ? -0.08 : 0.07);
    if (hang) {
      grip(p, 1.57, wallZ);
      leg(p, "l", 0.13, 0.26, 1, 0.95);
      leg(p, "r", 0.07, -0.05, 1, 0.62);
    } else {
      arm(p, "l", 1.23, wallZ, 1, 0.13);
      arm(p, "r", 1.04, wallZ, 1, -0.13);
      leg(p, "l", 0.42, wallZ - 0.1, 1, 1.35);
      leg(p, "r", 0.15, wallZ - 0.21 + 0.03 * Math.sin(t * 6), 1, 0.85);
    }
    return p;
  };
  const skid = (p: Pose): Pose => {
    translateAll(p, 0.39 - p.pelvis[1], -0.1 - p.pelvis[2]);
    rotYZ(p, p.pelvis, upperNames, -0.58);
    leg(p, "l", 0.13, 0.64, 1, 0.02);
    leg(p, "r", 0.09, -0.38, 1, 0.5);
    arm(p, "l", 0.66, 0.55, 1);
    arm(p, "r", 0.48, -0.42, 1);
    footGround(p);
    return p;
  };
  type AirKey = "idle" | "compress" | "launch" | "apex" | "fall" | "impact" | "coil" | "burst" | "wallpush";
  type Limb4 = [number, number, number?, number?];
  const airKey = (kind: AirKey, t: number): Pose => {
    const p = kind === "compress" ? P("crouch", 0.4) : kind === "impact" ? P("land", 0.34) : idle(t);
    const set = (hy: number, hz: number, lean: number, arms: [[number, number], [number, number]], legs: [Limb4, Limb4]): Pose => {
      translateAll(p, hy - p.pelvis[1], hz - p.pelvis[2]);
      rotYZ(p, p.pelvis, upperNames, lean);
      for (let i = 0; i < 2; i++) {
        const s: Side = i ? "r" : "l";
        const [ay, az] = arms[i] as [number, number];
        arm(p, s, ay, az);
        const [ly, lz, lk, lp] = legs[i] as Limb4;
        leg(p, s, ly, lz, lk, lp);
      }
      return p;
    };
    switch (kind) {
      case "compress": return set(0.68, -0.1, 0.21, [[0.95, -0.25], [0.9, -0.4]], [[0.12, 0.32, 1, 0.5], [0.12, -0.3, 1, 0.48]]);
      case "launch": return set(0.96, -0.08, 0.12, [[1.68, 0.5], [1.6, -0.19]], [[0.12, -0.33, 1, 0.85], [0.31, 0.32, 1, 0.75]]);
      case "apex": return set(0.94, -0.03, 0.19, [[1.2, -0.48], [1.53, 0.48]], [[0.64, 0.48, 1, 0.72], [0.34, -0.32, 1, 0.92]]);
      case "fall": return set(0.94, -0.06, -0.08, [[1.35, 0.43], [1.35, -0.37]], [[0.1, 0.27, 1, 0.45], [0.15, -0.13, 1, 0.72]]);
      case "impact": return set(0.56, -0.08, 0.31, [[0.94, 0.53], [0.87, -0.31]], [[0.12, 0.31, 1, 0.48], [0.12, -0.28, 1, 0.48]]);
      case "coil": return set(0.95, -0.08, -0.2, [[1.49, -0.35], [1.4, 0.47]], [[0.67, 0.37, 1, 1.1], [0.62, -0.05, 1, 1.0]]);
      case "burst": return set(0.94, -0.12, 0.17, [[1.66, 0.43], [1.51, -0.42]], [[0.2, -0.48, 1, 0.9], [0.61, 0.55, 1, 1.1]]);
      case "wallpush": return set(0.95, 0.07, 0.4, [[1.28, 0.58], [1.12, -0.3]], [[0.19, -0.58, 1, 1.2], [0.47, 0.32, 1, 0.8]]);
      default: return idle(t);
    }
  };
  const sequence = (keys: readonly (readonly [number, AirKey])[], u: number, t: number): Pose => {
    const cut = keys.findIndex((x) => x[0] >= u);
    if (cut <= 0) return airKey((keys[cut < 0 ? keys.length - 1 : 0] as readonly [number, AirKey])[1], t);
    const a = keys[cut - 1] as readonly [number, AirKey];
    const b = keys[cut] as readonly [number, AirKey];
    return worldBlend(airKey(a[1], t), airKey(b[1], t), smooth((u - a[0]) / (b[0] - a[0])));
  };
  const jumpKeys = [[0, "idle"], [0.095, "compress"], [0.175, "launch"], [0.4, "apex"], [0.69, "fall"], [0.79, "fall"], [0.86, "impact"], [1, "idle"]] as const;
  const doubleKeys = [[0, "idle"], [0.085, "compress"], [0.15, "launch"], [0.31, "apex"], [0.39, "coil"], [0.48, "burst"], [0.61, "apex"], [0.8, "fall"], [0.86, "impact"], [1, "idle"]] as const;
  const flipZ = (p: Pose): Pose => {
    for (const n of JOINTS) p[n] = [p[n][0], p[n][1], -p[n][2]];
    return p;
  };

  const pose = (id: MotionId, uIn: number, t = 0, strength = 0.75): Pose => {
    const u = clamp(uIn);
    const I = () => idle(t);
    let p: Pose;
    let k: number;
    switch (id) {
      case "idle": {
        // A sleepy, friendly wizard: a brief one-sided "really?" hand gesture.
        p = I();
        const breath = Math.sin(t * TAU / 3.1);
        leanUpper(p, 0.026 * breath * strength);
        tiltHead(p, -0.04 * Math.sin(t * TAU / 3.1 - 0.55) * strength);
        const f = smooth((u - 0.25) / 0.12) * smooth((0.83 - u) / 0.17) * strength;
        if (f > 0) {
          arm(p, "l", 1.15 + 0.16 * Math.sin(Math.PI * u), 0.38, f, 0.15);
          arm(p, "r", 1.0, -0.07, f * 0.55, -0.24);
        }
        break;
      }
      case "walk":
        p = cubicWalk(u);
        break;
      case "run":
      case "sprint":
        p = phase(id, u);
        break;
      case "carry":
        p = P("carry", u);
        break;
      case "brake": {
        p = phase("run", u * 0.75);
        p = worldBlend(p, I(), smooth((u - 0.12) / 0.48));
        rotYZ(p, p.pelvis, upperNames, -0.42 * envelope(u, 0.18, 0.7));
        translateAll(p, -0.13 * envelope(u, 0.2, 0.72), -0.08 * envelope(u, 0.2, 0.72));
        leg(p, "l", 0.1, 0.39, envelope(u, 0.25, 0.75), 0.55);
        leg(p, "r", 0.1, -0.27, envelope(u, 0.25, 0.75), 0.55);
        footGround(p);
        break;
      }
      case "crouch":
        k = smooth(u / 0.23) * smooth((1 - u) / 0.23);
        p = worldBlend(I(), P("crouch", u), k);
        swingArm(p, "l", 32, 74, k);
        swingArm(p, "r", -12, 63, k);
        footGround(p);
        break;
      case "crouchwalk":
        p = P("crouchWalk", u);
        break;
      case "slide":
        p = worldBlend(phase("sprint", u), skid(P("crouch", 0.4)), envelope(u, 0.16, 0.77));
        footGround(p);
        break;
      case "jump":
      case "double":
        p = sequence(id === "jump" ? jumpKeys : doubleKeys, u, t);
        {
          // Hold a single leading arm through the arc. On descent open
          // both arms for balance, then fold them into the landing.
          const rise = smooth((u - .08) / .30);
          const fall = smooth((u - .41) / .34);
          const land = smooth((u - .78) / .095);
          // Blend from the resting chain at the ends, not the transient
          // IK pole of the landing clip.
          const weight = smooth(u / .17) * smooth((1 - u) / .13);
          if (weight < 1) {
            const rest = I();
            for (const side of ["l","r"] as const) {
              const [a,b,c,d] = armNames(side) as [ArmJoint,ArmJoint,ArmJoint,ArmJoint];
              for (const j of [b,c,d]) p[j] = add(p[a], sub(rest[j], rest[a]));
            }
          }
          swingArm(p, "l", 16 - 55 * rise + 21 * fall + 44 * land, 68 + 10 * rise - 39 * fall + 12 * land, weight);
          swingArm(p, "r", 32 + 34 * rise - 18 * fall - 46 * land, 42 - 16 * rise + 17 * fall + 22 * land, weight);
        }
        break;
      case "wallslide":
        p = wall(I(), false, t);
        break;
      case "hang":
        p = wall(I(), true, t);
        break;
      case "walljump":
        if (u < 0.17) p = wall(I(), false, t);
        else if (u < 0.34) p = worldBlend(flipZ(wall(I(), false, t)), airKey("wallpush", t), smooth((u - 0.17) / 0.17));
        else p = sequence([[0.34, "wallpush"], [0.56, "apex"], [0.78, "fall"], [0.88, "impact"], [1, "idle"]], u, t);
        break;
      case "climb": {
        const a = wall(I(), true, t);
        const b = airKey("compress", t);
        const c2 = airKey("impact", t);
        p = u < 0.45 ? worldBlend(a, b, smooth(u / 0.45)) : u < 0.75 ? worldBlend(b, c2, smooth((u - 0.45) / 0.3)) : worldBlend(c2, I(), smooth((u - 0.75) / 0.25));
        break;
      }
      case "drop":
        p = I();
        k = envelope(u, 0.23, 0.65);
        leg(p, "l", 0.3, 0.08, k, 0.8);
        leg(p, "r", 0.26, -0.18, k, 0.8);
        arm(p, "l", 1.4, 0.27, k);
        arm(p, "r", 1.34, -0.24, k);
        break;
      case "throw": {
        p = I();
        const e = envelope(u, 0.12, 0.78);
        const snap = smooth((u - 0.28) / 0.18);
        const release = smooth((u - 0.46) / 0.33);
        rotYZ(p, p.pelvis, upperNames, lerp(-0.32, 0.37, snap) * e);
        arm(p, "l", lerp(1.56, 1.37, snap) - 0.3 * release, lerp(-0.45, 0.73, snap) - 0.18 * release, e, 0.16);
        arm(p, "r", 1.13, lerp(0.37, -0.35, snap), e, -0.2);
        leg(p, "l", 0.1, 0.26, e, 0.42);
        leg(p, "r", 0.1, -0.23, e, 0.42);
        footGround(p);
        break;
      }
    }
    return personality(p, id, t, u, strength);
  };

  const lockGait = (p: Pose, name: GaitId, u: number, strength = 1): Pose => {
    if (name === "walk") return solveWalk(p, u);
    if (name === "run" || name === "sprint") {
      // Apply the same continuous reach constraint as the procedural walk.
      const feet = (["l", "r"] as const).map(s => strideFoot(name, s, u));
      // Remove the residual forward drift of the recorded root. Travel
      // already comes from the player's speed, so it was counted twice.
      const center = name === "sprint" ? -.09 : .06;
      translateAll(p, 0, .86 * (center - p.pelvis[2]));
      let dy = 0;
      for (const f of feet) {
        const hip = p[`thigh_${f.side}`], ball = p[`ball_${f.side}`];
        const reach = restLength[`calf_${f.side}`] + restLength[`foot_${f.side}`] - .006;
        const r = restLength[`ball_${f.side}`];
        const dz = f.z - r * Math.cos(f.pitch) - hip[2];
        const h = Math.sqrt(Math.max(.001, reach*reach - (ball[0]-hip[0])**2 - dz*dz));
        const limit = f.y + r*Math.sin(f.pitch) + h - hip[1];
        // Ease the pelvis onto the reach constraint before landing.
        dy = softMin(dy, limit + .24 * smooth(f.y / .14), .06);
      }
      translateAll(p, dy);
      for (const f of feet) exactFoot(p, f.side, f.y, f.z, f.pitch);
      return p;
    }
    const gait = GAITS[name];
    const targets: Plant[] = [];
    const swings: Plant[] = [];
    for (const side of ["l", "r"] as const) {
      const [a, b] = gait.stance[side];
      const begin = pose(name, mod(a), 0, 0);
      const startZ = begin[`ball_${side}`][2];
      const w = contactWindow(name, side, u);
      if (w) targets.push({ side, y: 0, z: lerp(p[`ball_${side}`][2], startZ - gait.stride * w.elapsed, strength) });
      else {
        const rel = mod(u - a);
        const since = rel - (b - a);
        const remain = 1 - rel;
        const rawY = Math.max(0, footHeight(p, side));
        const rawZ = p[`ball_${side}`][2];
        const first = 1 - smooth(since / 0.115);
        const last = 1 - smooth(remain / 0.105);
        const weight = Math.max(first, last);
        if (weight > 0) {
          const z = first > last ? startZ - gait.stride * (b - a) : startZ;
          const foot = p[`foot_${side}`], ball = p[`ball_${side}`];
          const pitch = Math.atan2(foot[1]-ball[1], ball[2]-foot[2]);
          swings.push({ side, y: lerp(rawY, 0, weight), z: lerp(rawZ, z, weight), pitch: lerp(pitch, .48, weight) });
        }
      }
    }
    if (targets.length) pinFeet(p, targets);
    for (const t of swings) exactFoot(p, t.side, t.y, t.z, t.pitch);
    clearFloor(p);
    return p;
  };

  /** The world pass: planted feet, hands on ledges and walls, nothing under the floor. */
  const contacts = (p: Pose, id: MotionId, u: number, w: Surroundings): Pose => {
    if (isGait(id)) return lockGait(p, id, u);
    if (id === "hang" || id === "wallslide") {
      if (id === "hang") grip(p, w.ledge?.top ?? 1.57, w.ledge?.z ?? 0.47);
      else {
        const wallZ = w.wallZ ?? 0.47;
        arm(p, "l", 1.23, wallZ, 1, p.upperarm_l[0]);
        arm(p, "r", 1.04, wallZ, 1, p.upperarm_r[0]);
      }
      return p;
    }
    if (id === "climb") {
      if (w.ledge) {
        const { z, top: y } = w.ledge;
        const rawHands = { l: [...p.hand_l] as Vec3, r: [...p.hand_r] as Vec3 };
        if (u < 0.6) grip(p, y, z, u < 0.48 ? ["l", "r"] : ["l"]);
        for (const side of ["l", "r"] as const) {
          const release = side === "r" ? 0.48 : 0.6;
          if (u >= release && u < release + 0.18) {
            const q = rawHands[side];
            const k = smooth((u - release) / 0.18);
            arm(p, side, lerp(y, q[1], k), lerp(z, q[2], k), 1, lerp(p[`upperarm_${side}`][0], q[0], k));
          }
        }
        if (u > 0.39) {
          const k = smooth((u - 0.39) / 0.17);
          pinFeet(p, [{ side: "l", y: lerp(footHeight(p, "l"), y, k), z: lerp(p.ball_l[2], z + 0.19, k) }]);
        }
        if (u > 0.76) {
          const k = smooth((u - 0.76) / 0.14);
          pinFeet(p, [{ side: "r", y: lerp(footHeight(p, "r"), y, k), z: lerp(p.ball_r[2], z + 0.4, k) }, { side: "l", y, z: z + 0.19 }]);
        }
      }
      return p;
    }
    if (w.ground) {
      const support = (["l", "r"] as const).filter((k) => footHeight(p, k) < 0.09);
      if (!support.length) support.push(footHeight(p, "l") < footHeight(p, "r") ? "l" : "r");
      pinFeet(p, support.map((side) => ({ side, y: 0, z: p[`ball_${side}`][2] })));
    }
    clearFloor(p, Math.min(0, w.ground ? 0 : (w.floorBelow ?? -Infinity)));
    return p;
  };
  const holdProp = (p: Pose): Pose => {
    arm(p, "l", Math.max(0.94, p.pelvis[1] + 0.24), 0.47, 1, p.upperarm_l[0]);
    return p;
  };
  const alignAction = (p: Pose, id: MotionId, u: number): Pose => {
    if (id !== "throw") return p;
    const event = ACTION_CONTACT.throw;
    const k = 1 - smooth(Math.abs(u - ACTION_MARK.throw) / 0.15);
    if (k > 0) arm(p, "l", event.y, event.z, k, 0.16);
    return p;
  };
  const upperAction = (base: Pose, action: Pose, amount = 1): Pose => {
    const diff = sub(base.pelvis, action.pelvis);
    const p = copy(base);
    for (const n of upperNames) p[n] = add(action[n], diff);
    return amount < 1 ? worldBlend(base, p, amount) : p;
  };
  return { pose, contacts, holdProp, alignAction, upperAction, rig, copy };
};
