// Jay's skeleton (ported from the movement lab 03.1, "reference-driven deterministic procedural
// skeleton"): the CC0 reference clips, local quaternion slerp, forward kinematics and a
// speed-driven gait blend. Positions are metres, +z forward in his own space, +y up. Pure: no
// DOM, no clock; time arrives as numbers.

export const JOINTS = [
  "root", "pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head", "head_leaf",
  "clavicle_l", "upperarm_l", "lowerarm_l", "hand_l", "middle_01_l",
  "clavicle_r", "upperarm_r", "lowerarm_r", "hand_r", "middle_01_r",
  "thigh_l", "calf_l", "foot_l", "ball_l", "ball_leaf_l",
  "thigh_r", "calf_r", "foot_r", "ball_r", "ball_leaf_r",
] as const;
export type Joint = (typeof JOINTS)[number];
export type Side = "l" | "r";
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type Pose = Record<Joint, Vec3>;

/** The shipped clip data (assets/jay/clips.json, made by tools/jay-art/clips.mjs). */
export type ClipData = {
  joints: readonly string[];
  bones: readonly { parent: number; t: readonly number[]; s: readonly number[] }[];
  clips: Readonly<Record<string, { duration: number; times: readonly number[]; t: readonly (readonly number[])[]; q: readonly (readonly number[])[] }>>;
};

export const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, u: number): number => a + (b - a) * u;
export const smooth = (u: number): number => {
  const v = clamp(u);
  return v * v * (3 - 2 * v);
};
export const mod = (n: number, m = 1): number => ((n % m) + m) % m;
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const mix = (a: Vec3, b: Vec3, u: number): Vec3 => [lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u)];
export const len = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const qnorm = (q: Quat): Quat => {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
};
const slerp = (a: Quat, bIn: Quat, u: number): Quat => {
  let b = bIn;
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) {
    b = [-b[0], -b[1], -b[2], -b[3]];
    d = -d;
  }
  if (d > 0.9995) return qnorm([lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u), lerp(a[3], b[3], u)]);
  const t = Math.acos(clamp(d, -1, 1));
  const v = Math.sin(t);
  const ka = Math.sin((1 - u) * t) / v;
  const kb = Math.sin(u * t) / v;
  return qnorm([a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb, a[3] * ka + b[3] * kb]);
};
const qmul = (a: Quat, b: Quat): Quat => {
  const [x, y, z, w] = a;
  const [X, Y, Z, W] = b;
  return [w * X + x * W + y * Z - z * Y, w * Y - x * Z + y * W + z * X, w * Z + x * Y - y * X + z * W, w * W - x * X - y * Y - z * Z];
};
const rotate = (q: Quat, v: Vec3): Vec3 => {
  const o = qmul(qmul(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]]);
  return [o[0], o[1], o[2]];
};

/** A sampled clip pose: the pelvis translation and every joint's local rotation. */
export type KeyPose = { t: Vec3; q: Quat[]; name: string; time: number };

type Clip = { duration: number; times: readonly number[]; t: Vec3[]; q: Quat[][] /* [frame][joint] */ };

const decode = (data: ClipData): Record<string, Clip> => {
  const out: Record<string, Clip> = {};
  for (const [name, c] of Object.entries(data.clips)) {
    const n = c.times.length;
    const q: Quat[][] = Array.from({ length: n }, () => []);
    c.q.forEach((row, j) => {
      for (let f = 0; f < n; f++) {
        const o = row.length === 4 ? 0 : f * 4;
        (q[f] as Quat[])[j] = qnorm([(row[o] ?? 0) / 32767, (row[o + 1] ?? 0) / 32767, (row[o + 2] ?? 0) / 32767, (row[o + 3] ?? 0) / 32767]);
      }
    });
    out[name] = { duration: c.duration, times: c.times, t: c.t.map((v) => [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0]), q };
  }
  return out;
};

export type Rig = ReturnType<typeof makeRig>;

export const makeRig = (data: ClipData) => {
  if (data.joints.length !== JOINTS.length || data.joints.some((j, i) => j !== JOINTS[i])) throw new Error("Jay's clip data has other joints");
  const clips = decode(data);
  const clip = (name: string): Clip => {
    const c = clips[name];
    if (!c) throw new Error(`Jay's clip data has no ${name}`);
    return c;
  };
  const bones = data.bones.map((b) => ({ parent: b.parent, t: [b.t[0] ?? 0, b.t[1] ?? 0, b.t[2] ?? 0] as Vec3, s: [b.s[0] ?? 1, b.s[1] ?? 1, b.s[2] ?? 1] as Vec3 }));
  const PELVIS = JOINTS.indexOf("pelvis");
  // Source translations are in Blender's local axes: y = travel, z = height.
  const rootTravel: Record<string, number> = Object.fromEntries(Object.entries(clips).map(([k, c]) => [k, (c.t.at(-1) as Vec3)[1] - (c.t[0] as Vec3)[1]]));

  const keyAt = (name: string, tIn: number, inPlace = true): KeyPose => {
    const c = clip(name);
    const t = clamp(tIn, 0, c.duration);
    const ts = c.times;
    let low = 0;
    let high = ts.length - 1;
    while (high - low > 1) {
      const m = (high + low) >> 1;
      if ((ts[m] as number) <= t) low = m;
      else high = m;
    }
    const u = clamp((t - (ts[low] as number)) / ((ts[high] as number) - (ts[low] as number) || 1));
    const a = c.t[low] as Vec3;
    const b = c.t[high] as Vec3;
    const translation = mix(a, b, u);
    if (inPlace) {
      const first = c.t[0] as Vec3;
      const last = c.t.at(-1) as Vec3;
      translation[1] -= first[1] + ((rootTravel[name] ?? 0) * t) / c.duration;
      translation[0] -= lerp(first[0], last[0], t / c.duration);
    }
    const qa = c.q[low] as Quat[];
    const qb = c.q[high] as Quat[];
    return { t: translation, q: qa.map((q, i) => slerp(q, qb[i] as Quat, u)), name, time: t };
  };

  const fk = (pose: KeyPose): Pose => {
    const points: Vec3[] = [];
    const rots: Quat[] = [];
    const scales: Vec3[] = [];
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i] as (typeof bones)[number];
      const t = i === PELVIS ? pose.t : b.t;
      const q = pose.q[i] as Quat;
      if (b.parent < 0) {
        points.push(t);
        rots.push(q);
        scales.push(b.s);
      } else {
        const scale = scales[b.parent] as Vec3;
        const local: Vec3 = [t[0] * scale[0], t[1] * scale[1], t[2] * scale[2]];
        points.push(add(points[b.parent] as Vec3, rotate(rots[b.parent] as Quat, local)));
        rots.push(qnorm(qmul(rots[b.parent] as Quat, q)));
        scales.push([b.s[0] * scale[0], b.s[1] * scale[1], b.s[2] * scale[2]]);
      }
    }
    return Object.fromEntries(JOINTS.map((n, i) => [n, points[i] as Vec3])) as Pose;
  };

  const blend = (a: KeyPose, b: KeyPose, u: number): KeyPose => ({
    t: mix(a.t, b.t, u),
    q: a.q.map((q, i) => slerp(q, b.q[i] as Quat, u)),
    name: u < 0.5 ? a.name : b.name,
    time: u < 0.5 ? a.time : b.time,
  });

  // Comparable left-foot forward-contact frames in each gait's source.
  const offsets: Record<string, number> = { idle: 0 };
  const sourceSpeed: Record<"walk" | "run" | "sprint", number> = { walk: 0, run: 0, sprint: 0 };
  for (const name of ["walk", "run", "sprint"] as const) {
    const c = clip(name);
    sourceSpeed[name] = Math.abs(rootTravel[name] ?? 0) / c.duration;
    const samples = c.times.slice(0, -1).map((t) => {
      const p = fk(keyAt(name, t));
      return { t, forward: p.foot_l[2] - p.pelvis[2], height: p.ball_l[1] };
    });
    const minimum = Math.min(...samples.map((s) => s.height));
    const contact = samples.filter((s) => s.height < minimum + 0.12).sort((a, b) => b.forward - a.forward)[0];
    offsets[name] = (contact?.t ?? 0) / c.duration;
  }
  const phasePose = (name: string, phase: number): KeyPose => keyAt(name, mod(phase + (offsets[name] ?? 0)) * clip(name).duration);
  const locomotion = (speed: number, phase: number, idleTime = 0): KeyPose => {
    const v = Math.abs(speed);
    const { walk: w, run: r, sprint: s } = sourceSpeed;
    const idle = clip("idle");
    if (v < w) return blend(keyAt("idle", mod(idleTime, idle.duration)), phasePose("walk", phase), smooth(v / w));
    if (v < r) return blend(phasePose("walk", phase), phasePose("run", phase), smooth((v - w) / (r - w)));
    return blend(phasePose("run", phase), phasePose("sprint", phase), smooth((v - r) / (s - r)));
  };
  return { keyAt, fk, blend, phasePose, locomotion, sourceSpeed, duration: (name: string) => clip(name).duration };
};
