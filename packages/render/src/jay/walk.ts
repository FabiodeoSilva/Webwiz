// Jay's profile walk. All distances in metres, angles in degrees at the
// authoring boundary. Phase zero is near heel contact. Simulation owns travel.
import { limb } from "./motion.js";
import { add, clamp, len, mod, smooth, type Pose, type Rig, type Side, type Vec3 } from "./skeleton.js";

export type WalkSettings = { stride?: number; bounce?: number; arms?: number; posture?: number };
export const walkStride = (options: WalkSettings = {}) => clamp(options.stride ?? 1.22, 1, 1.34);
export const heelLength = 0.19;
const rad = Math.PI / 180;
const { cos, sin } = Math;
const sides = ["l", "r"] as const;

// Periodic cubic Hermite interpolation. Zero tangents at reversals keep soles
// above the floor. Shared slopes retain momentum through the other keys.
const track = (times: number[], v: number[]) => {
  const n = v.length;
  const duration = (i: number) => (times[i + 1] ?? 1) - times[i]!;
  const slopes = v.map((a, i) => (v[(i + 1) % n]! - a) / duration(i));
  const tangents = slopes.map((b, i) => {
    const a = slopes[(i + n - 1) % n]!;
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  });
  return (t: number) => {
    let i = 0;
    while (i + 1 < n && times[i + 1]! <= t) i++;
    const j = (i + 1) % n;
    const h = duration(i);
    const u = (t - times[i]!) / h;
    return v[i]! + (v[j]! - v[i]!) * smooth(u)
      + h * u * (1 - u) * ((1 - u) * tangents[i]! - u * tangents[j]!);
  };
};

// Contact, load, down / opposite release, passing, high, reach and opposite
// contact. The second half settles a little earlier and carries less height.
const beats = [0, .043, .093, .165, .252, .353, .438, .5, .541, .589, .66, .748, .845, .935];
const pelvis = track(beats,[.878,.862,.852,.875,.9,.909,.898,.876,.86,.854,.875,.898,.905,.895]);
const drift = track(beats,[-.006,-.009,-.01,-.004,.005,.011,.004,-.004,-.008,-.008,-.002,.006,.01,.003]);
const shift = track(beats,[.002,.014,.024,.034,.036,.029,.014,-.002,-.014,-.024,-.033,-.035,-.028,-.013]);
const hips = track(beats,[8,8,7,4,0,-5,-7,-8,-8,-7,-4,0,5,7]);
const chest = track(beats,[9,10,11,10,8.2,7.1,7.6,8.7,9.8,10.6,9.6,8,7.2,7.8]);
const gaze = track(beats,[16,16.5,17.8,18.4,17,15.6,15.5,16,16.4,17.1,17.7,16.9,15.4,15.2]);
const armKeys = [0,.06,.15,.26,.38,.5,.554,.635,.76,.89];
const shoulder = track(armKeys,[-32,-34,-31,-17,5,18,20,14,-4,-21]);
const elbow = track(armKeys,[23,22,21,23,29,35,39,38,33,27]);
const swingTimes = [0,.04,.082,.22,.33,.42,.50,.562,.605,.66,.732,.80,.88,.935,.975];
const rawPitch = track(swingTimes,[13,21,26,25,24,29,38,52,63,69,61,47,29,15,11]);
// Symmetric in phase, including the loop seam. Round the transition
// from heel strike to flat support without delaying the contact point.
const pitch = (t: number) => .44 * rawPitch(t)
  + .28 * (rawPitch(mod(t - .048)) + rawPitch(mod(t + .048)));
const lift = track(swingTimes,[0,0,0,0,0,0,0,0,0,.064,.132,.109,.053,.023,.007]);
const toe = track(swingTimes,[13,5,0,0,0,0,0,0,0,-14,-20,-12,-3,5,12]);

export const walkFoot = (phase: number, side: Side, stride = 1.22) => {
  const t = mod(phase - (side === "l" ? 0 : .5));
  const q = clamp((t - .605) / .395);
  const flight = q + .19 * q * (1 - q);
  const heel = Math.max(0, toe(t)) * rad;
  const z = .145 + stride * (.216 - t + smooth(flight)) - heelLength * (1 - cos(heel));
  return { t, z, heel, planted: t <= .605, heelOnly: t < .082 };
};

export const makeWalk = (rig: Rig) => {
  const ref = rig.fk(rig.phasePose("walk", .1));
  const links = sides.map(s => ({
    s, sign: s === "l" ? 1 : -1, hip: len(ref.pelvis, ref[`thigh_${s}`]),
    thigh: len(ref[`thigh_${s}`], ref[`calf_${s}`]), shin: len(ref[`calf_${s}`], ref[`foot_${s}`]),
    sole: len(ref[`foot_${s}`], ref[`ball_${s}`]), tip: len(ref[`ball_${s}`], ref[`ball_leaf_${s}`]),
  }));
  return (phase: number, settings: WalkSettings = {}, pace = 1, seconds = 0): Pose => {
    const u = mod(phase), stride = walkStride(settings), speed = clamp(pace, .45, 1.65);
    const p = {} as Pose;
    const x = shift(u), z = drift(u);
    const yaw = rad * hips(u);
    let y = .879 + (pelvis(u) - .879) * clamp(settings.bounce ?? 1, .3, 1.5);
    const targets = links.map(({ s, sign, hip, sole, thigh, shin }) => {
      const f = walkFoot(u, s, stride);
      const roll = sign * shift(u) * 1.46;
      const offset: Vec3 = [x + sign * hip * cos(yaw) * cos(roll), hip * sin(roll), z + sign * hip * sin(yaw) * cos(roll)];
      const h = lift(f.t) * (.86 + .14 * speed) + heelLength * sin(f.heel);
      const ball: Vec3 = [sign * .094, h, f.z];
      const a = rad * pitch(f.t);
      const ankle = add(ball, [0, sole * sin(a), -sole * cos(a)]);
      const max = Math.sqrt(Math.max(0, (thigh + shin - .003) ** 2 - (ankle[0] - offset[0]) ** 2 - (ankle[2] - offset[2]) ** 2));
      const limit = ankle[1] + max - offset[1];
      y = Math.min(y, limit) - .003 * clamp(1 - Math.abs(y - limit) / .012) ** 2;
      return { offset, ankle, ball, angle: toe(f.t) * rad };
    });
    p.root = [0,0,0];
    p.pelvis = [x,y,z];
    for (const [i, { s, thigh, shin, tip }] of links.entries()) {
      const { offset, ankle, ball, angle } = targets[i]!;
      const top = add(offset, [0,y,0]);
      p[`thigh_${s}`] = top;
      p[`calf_${s}`] = add(top, [0,-thigh,0]);
      p[`foot_${s}`] = add(top, [0,-thigh-shin,0]);
      limb(p, [`thigh_${s}`, `calf_${s}`, `foot_${s}`], ankle, add(top,[0,-.12,1]));
      p[`ball_${s}`] = ball;
      p[`ball_leaf_${s}`] = add(ball, [0, tip*sin(angle), tip*cos(angle)]);
    }
    const bone = (a: keyof Pose, b: keyof Pose, angle: number, side: number) => {
      const d = len(ref[a], ref[b]), r = angle * rad;
      p[b] = add(p[a], [d*sin(side),d*cos(side)*cos(r),d*cos(side)*sin(r)]);
    };
    // Attention has its own clock. A short look down the page followed by
    // a longer recovery, independent of the stepping rhythm.
    const time = mod(seconds, 6.65);
    const notice = smooth((time - 1.32) / .26) * (1 - smooth((time - 2.19) / .52));
    const lean = chest(u) + 3.3 * (speed-1) + (settings.posture ?? 0) + 2.2 * notice;
    bone("pelvis","spine_01",lean*.74,-x);
    bone("spine_01","spine_02",lean,-x);
    bone("spine_02","spine_03",lean*1.1,-x);
    bone("spine_03","neck_01",lean+2.1,-x);
    bone("neck_01","Head",gaze(u)+7+notice*4,-x*.5);
    bone("Head","head_leaf",gaze(u)+notice*7.3,0);
    for (const {s,sign} of links) {
      const collar = `clavicle_${s}` as const, arm = `upperarm_${s}` as const;
      const fore = `lowerarm_${s}` as const, hand = `hand_${s}` as const;
      bone("spine_03",collar,17,.18*sign);
      const swivel = -.29 - sign * hips(mod(u-.035)) * rad;
      const d = len(ref[collar],ref[arm]);
      p[arm] = add(p[collar], [sign*d*cos(swivel),0,d*sin(swivel)]);
      const t = mod(u + (s === "l" ? -.019 : .503));
      const weight = (settings.arms ?? 1) * (.75 + speed*.25);
      const upper = -13 + (shoulder(t)+10) * weight + sign*1.8 - 2.6*notice;
      const bend = elbow(t) + sign*2 + (s==="l" ? notice*6 : 0);
      bone(arm,fore,180-upper,.16*sign);
      bone(fore,hand,180-upper-bend,-.12*sign);
      bone(hand,`middle_01_${s}`,184-upper-elbow(mod(t-.055)),-.09*sign);
    }
    return p;
  };
};
