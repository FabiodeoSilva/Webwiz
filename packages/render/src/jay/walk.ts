// Walking only. Author in metres around the moving ground origin. One phase unit
// is two steps. The driver owns translation, facing, terrain and acceleration.
import { GAITS, limb } from "./motion.js";
import { add, clamp, len, lerp, mod, smooth, sub, mul, mix, type Joint, type Pose, type Rig, type Side, type Vec3 } from "./skeleton.js";

export type WalkStyle = "neutral" | "curious" | "confident" | "playful";
export type WalkSettings = { style?: WalkStyle; intensity?: number };
const tau = 2 * Math.PI;
const sides = ["l", "r"] as const;
const { cos, sin } = Math;
const stride = GAITS.walk.stride;
const support = 0.6;
export const heelLength = 0.19;
export const walkLead = 0.446;

// Ball contact follows heel contact. The virtual heel is 19 cm behind the ball.
// The projected forefoot rises during heel strike and rolls off at toe release.
export const walkFoot = (phase: number, side: Side) => {
  const t = mod(phase - GAITS.walk.stance[side][0]);
  const q = clamp((t - support) / (1 - support));
  const roll = smooth(t / 0.076);
  const land = smooth((q - 0.69) / 0.31);
  const heel = 0.24 * (1 - roll + land);
  // Bring the passing foot under the hip sooner without breaking the
  // zero velocity of the world-space contact at either end.
  const flight = q + 0.065 * sin(Math.PI * q) ** 2;
  const travel = lerp(flight - sin(tau * flight) / tau, smooth(flight), 0.52);
  const z = walkLead - stride * t + stride * travel - heelLength * (1 - cos(heel));
  return { t, q, heel, z, planted: t <= support + 1e-9, heelOnly: t < 0.076 };
};

// Smooth periodic pelvis track with separate compression and passing beats.
// Knots are contact, down, passing, high and the next contact. The slope
// through contact is shared by adjacent steps.
const height = (phase: number, low: number, high: number, peak: number) => {
  const t = mod(phase, 0.5);
  const contact = low + (high - low) * 0.32;
  const start = t < 0.085;
  const end = t > peak;
  const a = start ? 0 : end ? peak : 0.085;
  const b = start ? 0.085 : end ? 0.5 : peak;
  const u = (t - a) / (b - a);
  const slope = -4.8 * (high - low) * (b - a);
  return lerp(start ? contact : end ? high : low, start ? low : end ? contact : high, smooth(u))
    + slope * (start ? u * (1 - u) ** 2 : end ? u * u * (u - 1) : 0);
};

export const makeWalk = (rig: Rig) => {
  const ref = rig.fk(rig.phasePose("walk", 0.1));
  const length = (a: Joint, b: Joint) => len(ref[a], ref[b]);
  // Recover the source performance from the 39 unique samples, including
  // the slight differences between the two sides. Smooth across the wrap.
  const count = 39;
  const clip = Array.from({ length: count }, (_, i) => rig.fk(rig.keyAt("walk", rig.duration("walk") * i / count)));
  const sample = (i: number) => clip[mod(i, count)] as Pose;
  const links = sides.map(s => ({
    s, sign: s === "l" ? 1 : -1,
    hip: length("pelvis", `thigh_${s}`),
    leg: length(`thigh_${s}`, `calf_${s}`) + length(`calf_${s}`, `foot_${s}`),
    foot: length(`foot_${s}`, `ball_${s}`), toe: length(`ball_${s}`, `ball_leaf_${s}`),
  }));
  return (phase: number, settings: WalkSettings = {}, pace = 1, seconds = 0): Pose => {
    const style = settings.style ?? "neutral";
    const amount = clamp(settings.intensity ?? 1, 0, 1.35);
    const curious = style === "curious" ? amount : 0;
    const proud = style === "confident" ? amount : 0;
    const play = style === "playful" ? amount : 0;
    const speed = clamp(pace, 0.25, 1.6);
    const u = mod(phase - GAITS.walk.stance.l[0]);
    const a = tau * u;
    const load = cos(2 * a - 0.92);
    const lift = sin(a - 0.33);
    const glance = smooth((sin(seconds * 1.63) - 0.46) / 0.54);
    const sway = (0.036 + 0.016 * play + 0.01 * proud) * sin(a + 0.22);
    const twist = (0.14 + 0.062 * proud + 0.055 * play) * cos(a);
    const low = 0.855 - 0.037 * curious + 0.012 * proud - 0.049 * play;
    let y = height(u, low, 0.899 - 0.022 * curious + 0.013 * proud + 0.017 * play, 0.297 + 0.04 * play);
    y += 0.009 * play * lift;
    const frame = mod(u + 0.048) * count;
    const i = Math.floor(frame);
    const t = frame - i;
    const prev = sample(i - 1), from = sample(i), to = sample(i + 1), next = sample(i + 2);
    // Uniform cubic B-spline. We interpolate local directions, then restore
    // each segment length. The pelvis and foot contact tracks stay procedural.
    const samplePoint = (n: Joint): Vec3 => {
      const axis = (j: 0 | 1 | 2) => (prev[n][j] * (1 - t) ** 3 + from[n][j] * (4 - 6*t*t + 3*t**3)
        + to[n][j] * (1 + 3*t + 3*t*t - 3*t**3) + next[n][j] * t**3) / 6;
      return [axis(0), axis(1), axis(2)];
    };
    const p = {} as Pose;
    const goals = links.map(({ s, sign, hip, leg, foot, toe }) => {
      const { t, q, heel, z } = walkFoot(phase, s);
      // Fold the trailing leg early, then let the foot skim forward.
      const swing = sin(Math.PI * (q + 0.102 * sin(Math.PI * q) ** 2)) ** 2;
      const raise = smooth((t - 0.365) / 0.235) * (1 - smooth(q / 0.74));
      const pitch = 0.45 - heel + 0.78 * raise + 0.17 * swing;
      const toePitch = heel - 0.33 * swing;
      const h = heelLength * sin(heel) + swing * (0.107 + 0.021 * speed + 0.108 * play + 0.036 * curious - 0.022 * proud);
      const ball: Vec3 = [sign * (0.087 + proud * 0.026 + swing * play * 0.039), h, z];
      const ankle = add(ball, [0, foot * sin(pitch), -foot * cos(pitch)]);
      const roll = 0.054 * lift * sign;
      const offset: Vec3 = [sway + sign * hip * cos(twist) * cos(roll), hip * sin(roll), sign * hip * sin(twist) * cos(roll)];
      // Soft reach limit keeps the knee slightly flexed even on long steps.
      const span = (leg - 0.004) ** 2 - (offset[0] - ankle[0]) ** 2 - (offset[2] - ankle[2]) ** 2;
      const limit = ankle[1] + Math.sqrt(Math.max(0, span)) - offset[1];
      y = Math.min(y, limit) - 0.004 * clamp(1 - Math.abs(y - limit) / 0.016) ** 2;
      return { s, offset, ankle, ball, tip: add(ball, [0, toe * sin(toePitch), toe * cos(toePitch)]) };
    });
    p.root = [0, 0, 0];
    p.pelvis = [sway, y, 0];
    for (const { s, offset, ankle, ball, tip } of goals) {
      p[`thigh_${s}`] = add(offset, [0, y, 0]);
      const hip = p[`thigh_${s}`];
      p[`calf_${s}`] = add(hip, [0, -length(`thigh_${s}`, `calf_${s}`), 0]);
      p[`foot_${s}`] = add(p[`calf_${s}`], [0, -length(`calf_${s}`, `foot_${s}`), 0]);
      limb(p, [`thigh_${s}`, `calf_${s}`, `foot_${s}`], ankle, add(hip, [0, -0.12, 1]));
      p[`ball_${s}`] = ball;
      p[`ball_leaf_${s}`] = tip;
    }
    // The head can investigate independently of the chest. Leave the legs on
    // distance time even during a glance, a held high pose or a slow start.
    const reach = curious * (0.185 + 0.096 * glance);
    const lean = 0.077 + reach - proud * 0.124 + 0.066 * play + 0.062 * (speed - 1) + (0.018 + 0.046 * play) * load;
    const gaze = 0.05 + curious * (0.23 - 0.39 * glance) - 0.21 * proud + 0.12 * play * sin(a - 1.1) + 0.022 * sin(2 * a - 1);
    const bone = (from: Joint, to: Joint, angle: number, lateral: number) => {
      const d = length(from, to);
      p[to] = add(p[from], [d * sin(lateral), d * cos(lateral) * cos(angle), d * cos(lateral) * sin(angle)]);
    };
    bone("pelvis", "spine_01", lean * 0.6, -sway);
    bone("spine_01", "spine_02", lean, -sway);
    bone("spine_02", "spine_03", lean * 1.16, -sway);
    bone("spine_03", "neck_01", lean + 0.066 + 0.12 * curious, -sway);
    bone("neck_01", "Head", gaze + 0.13, -sway * 0.6);
    bone("Head", "head_leaf", gaze, 0);
    const turn = -(0.145 + 0.08 * proud + 0.092 * play) * cos(a - 0.15);
    for (const { s, sign } of links) {
      const shoulder = `upperarm_${s}` as const;
      const collar = `clavicle_${s}` as const;
      const elbow = `lowerarm_${s}` as const;
      const wrist = `hand_${s}` as const;
      bone("spine_03", collar, 0.27, sign * 0.18);
      const d = length(collar, shoulder);
      const back = turn - sign * (0.28 + 0.09 * proud);
      p[shoulder] = add(p[collar], [sign * d * cos(back), 0, sign * d * sin(back)]);
      const arc = a - 0.23 + 0.06 * sign;
      const swing = (0.34 + 0.12 * proud + 0.23 * play - 0.127 * curious) * (0.6 + 0.4 * speed);
      const upper = -0.115 - 0.13 * curious - sign * swing * cos(arc)
        + sign * 0.20 * curious * glance + 0.09 * play * sin(2 * arc - 0.3);
      const bend = 0.23 + 0.23 * curious + 0.076 * proud + 0.34 * play - sign * (0.104 + 0.13 * play) * cos(arc - 0.61);
      const fore = upper + bend + 0.08 * curious * sign * glance;
      bone(shoulder, elbow, Math.PI - upper, sign * (0.117 + 0.124 * proud + 0.17 * play));
      bone(elbow, wrist, Math.PI - fore, -sign * (0.09 + 0.12 * curious));
      bone(wrist, `middle_01_${s}`, Math.PI - fore + 0.11 + sign * 0.15 * sin(arc - 0.4), -sign * 0.08);
    }
    // Retain the distinct poses of the other settings. In the default walk
    // the clip supplies the entire spine, shoulder and arm choreography.
    const weight = 1 - clamp(curious + proud + play) * 0.78;
    const retarget = (parent: Joint, child: Joint, pitch = 0) => {
      const [x, y, z] = sub(samplePoint(child), samplePoint(parent));
      const raw: Vec3 = [x, y * cos(pitch) - z * sin(pitch), z * cos(pitch) + y * sin(pitch)];
      const v = mix(sub(authored[child], authored[parent]), raw, weight);
      p[child] = add(p[parent], mul(v, length(parent, child) / Math.max(1e-8, Math.hypot(...v))));
    };
    const authored = { ...p };
    const pitch = -0.046 + 0.048 * (speed - 1) + 0.013 * load;
    retarget("pelvis", "spine_01", pitch);
    retarget("spine_01", "spine_02", pitch);
    retarget("spine_02", "spine_03", pitch);
    retarget("spine_03", "neck_01", pitch);
    retarget("neck_01", "Head", 0.012);
    retarget("Head", "head_leaf", 0.012);
    for (const { s, sign } of links) {
      retarget("spine_03", `clavicle_${s}`);
      retarget(`clavicle_${s}`, `upperarm_${s}`);
      const accent = sign * (0.123 + 0.12 * (speed - 1)) * cos(a - 0.24);
      retarget(`upperarm_${s}`, `lowerarm_${s}`, accent + 0.113);
      retarget(`lowerarm_${s}`, `hand_${s}`, accent + 0.123 + sign * 0.052 * sin(a));
      retarget(`hand_${s}`, `middle_01_${s}`, accent + sign * 0.08 * sin(a - 0.34));
    }
    return p;
  };
};
