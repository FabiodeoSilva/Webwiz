// Jay's look, posed live from the skeleton each drawn frame: his V7 profile art with the walk V4
// generator's rig ported to run in the game: legs and slippers drawn from IK joints (hip → knee →
// ankle, a flexing ball hinge), sleeves bent at the elbow with lagging cloth, the robe and the hat's
// tip swaying, the head and torso turned. His art is read once into a display list and painted on
// one small canvas in our document layer (ADR-007's canvas tile): one element against the budget,
// never page HTML. Joint angles come from the lab skeleton projected onto his profile (z forward, y up).
import { JAY_HEIGHT_PX, JAY_M_PER_PX } from "./driver.js";
import { follower, clothPoint, type FabricState } from "./fabric.js";
import { heelLength } from "./walk.js";
import { PORTAL_KICK } from "./motion.js";
import { clamp, type Pose, type Side } from "./skeleton.js";

/** Where his feet are in the artboard (the middle of the box's bottom goes here). */
export const JAY_ANCHOR = { x: 290, y: 1170 } as const;
/** Display px per art unit: the art's hat tip (y 27) to the ground (y 1170) at JAY_HEIGHT_PX. */
export const JAY_PX_PER_UNIT = JAY_HEIGHT_PX / (1170 - 27);
/** The drawn window around him, art units: room for arms up, strides and a lifted leg. */
const VIEW = { x: -330, y: -180, w: 1240, h: 1440 } as const;
const GROUND = 1170;
const WORLD_SCALE = 1 / (JAY_M_PER_PX * JAY_PX_PER_UNIT);
/** Signed world coordinate, in the local artboard (before top group translation). */
export const jayFootContact = (ballZ: number, low: number, originX: number): Pt => [originX + ballZ * WORLD_SCALE, GROUND - 4.2 - low * WORLD_SCALE];

type Pt = readonly [number, number];
type Seg = { c: "M" | "C" | "Z"; p: Pt[] };

// --- paths: absolute M/L/H/V/Q/C/Z, held as cubics so any warp maps control points ---------------
const TOKENS = /[MLHVQCZmlhvqcz]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g;
/** Parses M/L/H/V/Q/C/Z, absolute or relative, with repeated coordinates. */
export const parsePath = (d: string): Seg[] => {
  const t = d.match(TOKENS) ?? [];
  const out: Seg[] = [];
  let i = 0;
  let cur: Pt = [0, 0];
  let start: Pt = [0, 0];
  let cmd = "";
  const isNum = (x: string | undefined) => x !== undefined && !/^[A-Za-z]$/.test(x);
  const pt = (rel: boolean): Pt => {
    const x = Number(t[i++]);
    const y = Number(t[i++]);
    return rel ? [cur[0] + x, cur[1] + y] : [x, y];
  };
  const mixp = (a: Pt, b: Pt, u: number): Pt => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  while (i < t.length) {
    if (!isNum(t[i])) cmd = t[i++] ?? "";
    else if (cmd === "M") cmd = "L";
    else if (cmd === "m") cmd = "l";
    const rel = cmd === cmd.toLowerCase();
    switch (cmd.toUpperCase()) {
      case "M":
        cur = start = pt(rel);
        out.push({ c: "M", p: [cur] });
        break;
      case "H":
      case "V":
      case "L": {
        const b: Pt = cmd.toUpperCase() === "H" ? [Number(t[i++]) + (rel ? cur[0] : 0), cur[1]]
          : cmd.toUpperCase() === "V" ? [cur[0], Number(t[i++]) + (rel ? cur[1] : 0)]
          : pt(rel);
        out.push({ c: "C", p: [mixp(cur, b, 1 / 3), mixp(cur, b, 2 / 3), b] });
        cur = b;
        break;
      }
      case "Q": {
        const q = pt(rel);
        const b = pt(rel);
        out.push({ c: "C", p: [mixp(cur, q, 2 / 3), mixp(b, q, 2 / 3), b] });
        cur = b;
        break;
      }
      case "C": {
        const a = pt(rel);
        const b = pt(rel);
        const c = pt(rel);
        out.push({ c: "C", p: [a, b, c] });
        cur = c;
        break;
      }
      case "Z":
        out.push({ c: "Z", p: [] });
        cur = start;
        if (isNum(t[i])) throw new Error("Jay's art has numbers after Z");
        break;
      default:
        throw new Error(`Jay's art uses an unsupported path command: ${String(cmd || t[i])}`);
    }
    if (out.at(-1)?.p.some((q) => !Number.isFinite(q[0]) || !Number.isFinite(q[1]))) throw new Error(`Jay's art has a short path: ${d.slice(0, 40)}`);
  }
  return out;
};
const f1 = (v: number): string => (Math.round(v * 10) / 10).toString();
export const pathD = (segs: readonly Seg[], warp: (p: Pt) => Pt = (p) => p): string =>
  segs.map((s) => (s.c === "Z" ? "Z" : `${s.c}${s.p.map((q) => { const w = warp(q); return `${f1(w[0])} ${f1(w[1])}`; }).join(" ")}`)).join(" ");

/**
 * Builds the segments `parsePath` would read from a path written with `pathD`'s 0.1 rounding,
 * without the string: the legs are drawn fresh each frame (`Number(f1(v))` is `round1(v)`).
 */
const round1 = (v: number): number => Math.round(v * 10) / 10 + 0; // + 0: no -0
const pathOf = () => {
  const out: Seg[] = [];
  let cur: Pt = [0, 0];
  let start: Pt = [0, 0];
  const at = (p: Pt): Pt => [round1(p[0]), round1(p[1])];
  const mixp = (a: Pt, b: Pt, u: number): Pt => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  const b = {
    M(p: Pt) { cur = start = at(p); out.push({ c: "M", p: [cur] }); return b; },
    L(p: Pt) { const e = at(p); out.push({ c: "C", p: [mixp(cur, e, 1 / 3), mixp(cur, e, 2 / 3), e] }); cur = e; return b; },
    Q(q: Pt, p: Pt) { const c = at(q), e = at(p); out.push({ c: "C", p: [mixp(cur, c, 2 / 3), mixp(e, c, 2 / 3), e] }); cur = e; return b; },
    C(p1: Pt, p2: Pt, p3: Pt) { const e = at(p3); out.push({ c: "C", p: [at(p1), at(p2), e] }); cur = e; return b; },
    Z() { out.push({ c: "Z", p: [] }); cur = start; return b; },
    /** As `pathD(segs, warp)` written into the path. */
    path(segs: readonly Seg[], warp: (p: Pt) => Pt) {
      for (const s of segs) {
        if (s.c === "Z") b.Z();
        else if (s.c === "M") b.M(warp(s.p[0] ?? [0, 0]));
        else b.C(warp(s.p[0] ?? [0, 0]), warp(s.p[1] ?? [0, 0]), warp(s.p[2] ?? [0, 0]));
      }
      return b;
    },
    segs: out,
  };
  return b;
};

// --- small 2D helpers (art units, y down) --------------------------------------------------------
const add2 = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
const sub2 = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const mul2 = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
const mix2 = (a: Pt, b: Pt, u: number): Pt => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
const norm2 = (a: Pt): Pt => {
  const l = Math.hypot(a[0], a[1]);
  return l ? [a[0] / l, a[1] / l] : [0, 0];
};
const normal2 = (a: Pt, b: Pt): Pt => {
  const v = norm2(sub2(b, a));
  return [-v[1], v[0]];
};
const rot2 = (a: Pt, deg: number): Pt => {
  const t = (deg * Math.PI) / 180;
  return [a[0] * Math.cos(t) - a[1] * Math.sin(t), a[0] * Math.sin(t) + a[1] * Math.cos(t)];
};
const around = (p: Pt, pivot: Pt, deg: number): Pt => add2(pivot, rot2(sub2(p, pivot), deg));
const smooth = (x: number): number => {
  const v = clamp(x);
  return v * v * (3 - 2 * v);
};
const DEG = 180 / Math.PI;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** A darker shade of a #rrggbb colour (the far side's limbs). */
export const dark = (c: string, t: number): string => {
  if (!/^#[0-9a-fA-F]{6}$/.test(c)) return c;
  return `#${[1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * (1 - t)).toString(16).padStart(2, "0")).join("")}`;
};

/** The two-bone leg solve of the V4 generator: the knee bends toward travel. */
const solveKnee = (hip: Pt, ankle: Pt, l1 = 100, l2 = 175): Pt => {
  const vec = sub2(ankle, hip);
  const dist = Math.hypot(vec[0], vec[1]);
  const u = norm2(vec);
  const d = Math.min(Math.max(dist, Math.abs(l1 - l2) + 1), l1 + l2 - 0.35);
  const proj = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(l1 * l1 - proj * proj, 0));
  return add2(hip, add2(mul2(u, proj), mul2([u[1], -u[0]], h)));
};

// The slipper: its V4 silhouette in an ankle-centred frame, as cubics.
const projectKnee = (hip: Pt, ankle: Pt, pose: Pose, side: Side): Pt => {
  const a = pose[`thigh_${side}`], b = pose[`calf_${side}`], c = pose[`foot_${side}`];
  const x = c[2] - a[2], y = a[1] - c[1], bx = b[2] - a[2], by = a[1] - b[1];
  const d = Math.max(1e-8, x*x + y*y);
  const along = (x*bx + y*by) / d, across = (y*bx - x*by) / d;
  const axis = sub2(ankle, hip);
  return add2(hip, [axis[0]*along + axis[1]*across, axis[1]*along - axis[0]*across]);
};

const FOOT = parsePath("M-29 0 C-33 19 -46 42 -42 58 Q-40 67 -20 68 C8 68 31 68 55 68 C78 68 113 69 133 64 Q140 61 139 56 C137 42 124 28 106 18 Q77 5 51 16 Q28 10 26 0");
const FOOT_SHINE = parsePath("M-26 18 Q-24 32 -34 52 Q-35 61 -21 63 L88 64 Q26 68 -21 66 Q-36 65 -37 58 Q-39 41 -26 18Z M76 19 Q113 20 127 43 Q108 28 76 26Z");
const FOOT_LINE = parsePath("M26 1 Q36 11 51 16");
const BALL_FOLD = parsePath("M58 18 Q66 23 73 35");

/** One profile measurement of a lab pose: what Jay's rig needs. */
type Measure = {
  pelvis: Pt; // (z, y) m
  spine: number;
  head: number;
  arm: Record<Side, [number, number]>;
  foot: Record<Side, { ballZ: number; pitch: number; toe: number; low: number }>;
};
const ang = (dz: number, dy: number): number => Math.atan2(dz, -dy);
const measure = (p: Pose): Measure => {
  const v = (a: keyof Pose, b: keyof Pose): [number, number] => [p[b][2] - p[a][2], p[b][1] - p[a][1]];
  const spine = wrap(Math.PI - ang(...v("pelvis", "neck_01")));
  const m: Measure = {
    pelvis: [p.pelvis[2], p.pelvis[1]],
    spine,
    head: wrap(Math.PI - ang(...v("neck_01", "head_leaf")) - spine),
    arm: { l: [0, 0], r: [0, 0] },
    foot: { l: { ballZ: 0, pitch: 0, toe: 0, low: 0 }, r: { ballZ: 0, pitch: 0, toe: 0, low: 0 } },
  };
  for (const s of ["l", "r"] as const) {
    const up = ang(...v(`upperarm_${s}`, `lowerarm_${s}`));
    const lo = ang(...v(`lowerarm_${s}`, `hand_${s}`));
    m.arm[s] = [up, wrap(lo - up)];
    const foot = v(`foot_${s}`, `ball_${s}`);
    const toe = v(`ball_${s}`, `ball_leaf_${s}`);
    m.foot[s] = {
      ballZ: p[`ball_${s}`][2],
      pitch: Math.atan2(-foot[1], foot[0]),
      toe: Math.atan2(-toe[1], toe[0]),
      low: Math.min(p[`ball_${s}`][1], p[`ball_leaf_${s}`][1]),
    };
  }
  return m;
};
/** Full angle up to `knee` degrees, a share of it beyond: a rigid robe can't curl like a spine. */
const soft = (a: number, knee: number, k: number): number => {
  const m = Math.abs(a);
  return Math.sign(a) * (m < knee ? m : knee + (m - knee) * k);
};

/** Cloth swing by motion: amplitude, and cycles per second of its phase. */
const CLOTH: Record<string, [number, number]> = {
  idle: [0.25, 0.5], walk: [0.58, 1.05], carry: [1, 1.25], run: [1.2, 1.8], sprint: [1.3, 2.2], brake: [0.8, 1.2],
  jump: [0.9, 1.2], double: [0.9, 1.2], walljump: [0.9, 1.4], wallslide: [0.6, 1.6], hang: [0.4, 0.7], climb: [0.6, 0.9],
  drop: [0.7, 1.2], crouch: [0.2, 0.5], crouchwalk: [0.8, 1.1], slide: [1, 1.8], throw: [0.7, 1.4], kick: [0.85, 1.8],
};

type Slopes = Readonly<Record<Side, number>>;
export type JayLook = {
  /** Poses him: the skeleton, the way he faces, the motion (for the cloth), seconds since the last draw. */
  draw(pose: Pose, facing: -1 | 1, motion: string, dt: number, grip?: { x: number; y: number; progress: number; nearOnly?: boolean }, kick?: { x: number; y: number; progress: number; spark?: boolean }, slopes?: Slopes, fabric?: FabricState): void;
  /** Places him in a w × h box: the feet on the middle of its bottom, moved by `offset` (px). */
  place(w: number, h: number, offset?: { x: number; y: number }): void;
  readonly el: HTMLCanvasElement;
  /**
   * The part of him drawn at a point on the page (client px), as he was last drawn, or null where
   * he isn't: the deepest named part first, then the parts it is in (the lab's flags).
   */
  partAt(clientX: number, clientY: number): JayPart[] | null;
  /** The angles he was last drawn at, in degrees from his rest pose: his head on his neck, and his lean (the lab's flags). */
  angles(): { head: number; lean: number } | null;
  destroy(): void;
};

/** His named parts, for the lab's flags: the art's groups, and the legs and feet drawn from his joints. */
export const JAY_PARTS = [
  "hat", "hatStar", "head", "hair", "face", "ear", "eyebrow", "eye", "mustache", "mouth", "goatee",
  "neck", "collar", "robe", "hem", "badge",
  "armFar", "handFar", "cuffFar", "armNear", "handNear", "cuffNear",
  "legFar", "footFar", "legNear", "footNear",
] as const;
export type JayPart = (typeof JAY_PARTS)[number];
/** The art's group ids that name a part (the near arm's, drawn first for the far arm, are renamed then). */
const PART_OF_ART: Readonly<Record<string, JayPart>> = {
  "hat-group": "hat", "slot-hat-star-pin": "hatStar", head: "head", "slot-hair": "hair", "slot-face-skin": "face",
  "slot-ear": "ear", "slot-eyebrow": "eyebrow", "slot-eye": "eye", "slot-mustache": "mustache", "slot-mouth": "mouth",
  "slot-goatee": "goatee", neck: "neck", collar: "collar", "robe-back": "robe", "slot-robe-hem-flame": "hem",
  accessories: "badge", "arm-near": "armNear", "slot-hand-near": "handNear", "profile-cuff": "cuffNear",
};
const FAR_OF: Partial<Record<JayPart, JayPart>> = { armNear: "armFar", handNear: "handFar", cuffNear: "cuffFar" };

// --- his art as a display list: groups and paths, painted on one small canvas ------------------
type Paint = string | null; // "#rrggbb", "url(#id)", or none
type Style = { fill: Paint; stroke: Paint; width: number; cap: CanvasLineCap; join: CanvasLineJoin; rule: CanvasFillRule; alpha: number };
type Art =
  | { tag: "g"; id: string; clip: string | null; at: Pt; style: Partial<Style>; kids: Art[] }
  | { tag: "path"; id: string; segs: Seg[]; style: Partial<Style> };
type Stop = { at: number; color: string; opacity: number };
type Grad = { radial: boolean; v: number[]; stops: Stop[] };

const pct = (v: string | null, d: number): number => {
  if (v === null || v === "") return d;
  return v.endsWith("%") ? Number(v.slice(0, -1)) / 100 : Number(v);
};
const styleOf = (e: Element): Partial<Style> => {
  const s: Partial<Style> = {};
  const a = (n: string) => e.getAttribute(n);
  const fill = a("fill");
  if (fill !== null) s.fill = fill === "none" ? null : fill;
  const stroke = a("stroke");
  if (stroke !== null) s.stroke = stroke === "none" ? null : stroke;
  if (a("stroke-width") !== null) s.width = Number(a("stroke-width"));
  if (a("stroke-linecap") !== null) s.cap = a("stroke-linecap") as CanvasLineCap;
  if (a("stroke-linejoin") !== null) s.join = a("stroke-linejoin") as CanvasLineJoin;
  if (a("fill-rule") !== null) s.rule = a("fill-rule") as CanvasFillRule;
  if (a("opacity") !== null) s.alpha = Number(a("opacity"));
  return s;
};
const translateOf = (t: string | null): Pt => {
  if (!t) return [0, 0];
  const m = /^translate\(\s*([-\d.]+)[\s,]+([-\d.]+)\s*\)$/.exec(t.trim());
  if (!m) throw new Error(`Jay's art uses an unsupported transform: ${t}`);
  return [Number(m[1]), Number(m[2])];
};
/** Reads his SVG once (a detached document: nothing of it enters any page). */
export const readJayArt = (win: Window, svgText: string) => {
  // The window's own parser (Window's type doesn't list its constructors).
  const Parser = (win as Window & { DOMParser?: typeof DOMParser }).DOMParser;
  if (!Parser) throw new Error("no DOMParser for Jay's art");
  const root = new Parser().parseFromString(svgText, "image/svg+xml").documentElement;
  if (root.localName !== "svg") throw new Error("Jay's art is not an SVG");
  const grads = new Map<string, Grad>();
  const clips = new Map<string, Seg[]>();
  for (const g of Array.from(root.querySelectorAll("linearGradient, radialGradient"))) {
    const radial = g.localName === "radialGradient";
    const a = (n: string, d: number) => pct(g.getAttribute(n), d);
    const v = radial ? [a("cx", 0.5), a("cy", 0.5), a("r", 0.5)] : [a("x1", 0), a("y1", 0), a("x2", 1), a("y2", 0)];
    const stops = Array.from(g.querySelectorAll("stop")).map((s) => ({ at: pct(s.getAttribute("offset"), 0), color: s.getAttribute("stop-color") ?? "#000000", opacity: pct(s.getAttribute("stop-opacity"), 1) }));
    grads.set(g.id, { radial, v, stops });
  }
  for (const c of Array.from(root.querySelectorAll("clipPath"))) clips.set(c.id, Array.from(c.querySelectorAll("path")).flatMap((p) => parsePath(p.getAttribute("d") ?? "")));
  const read = (e: Element): Art | null => {
    if (e.localName === "path") return { tag: "path", id: e.id, segs: parsePath(e.getAttribute("d") ?? ""), style: styleOf(e) };
    if (e.localName !== "g") return null;
    const clip = /^url\(#(.+)\)$/.exec(e.getAttribute("clip-path") ?? "")?.[1] ?? null;
    return { tag: "g", id: e.id, clip, at: translateOf(e.getAttribute("transform")), style: styleOf(e), kids: Array.from(e.children).map(read).filter((k): k is Art => k !== null) };
  };
  const jay = Array.from(root.children).find((e) => e.id === "jay");
  const art = jay ? read(jay) : null;
  if (!art || art.tag !== "g") throw new Error("Jay's art has no jay group");
  return { art, grads, clips };
};
export type JayArt = ReturnType<typeof readJayArt>;

const rgba = (c: string, opacity: number, shade: number): string => {
  const d = dark(c, shade);
  if (opacity >= 1 || !/^#[0-9a-fA-F]{6}$/.test(d)) return d;
  return `rgba(${[1, 3, 5].map((i) => parseInt(d.slice(i, i + 2), 16)).join(",")},${opacity})`;
};

/** Builds Jay on one canvas inside `box`: his rig painted live each frame. */
export type FollowSettings = {
  strength?: number; hat?: boolean; tip?: boolean; hair?: boolean; hem?: boolean;
  cuffs?: boolean; wrists?: boolean; badge?: boolean; eyes?: boolean;
};

const makeFollow = (settings: FollowSettings) => {
  const tip = follower(15,.53), brim = follower(22,.68), hair = follower(24,.65);
  const hem = follower(15,.74), lift = follower(19,.59), badge = follower(15,.58);
  const near = follower(17,.6), far = follower(17,.6);
  const handL = follower(24,.68), handR = follower(24,.68);
  const state = { active:false, tip:0, brim:0, hair:0, hem:0, lift:0, badge:0,
    near:0, far:0, handL:0, handR:0, blink:0, gaze:0 };
  let facing = 0, clock = 0, prevY = 0, prevAngle = 0, prevL = 0, prevR = 0;
  const update = (m: Measure, dt: number, dir: number) => {
    const reset = !state.active;
    const turn = !reset && facing !== dir ? 1 : 0;
    state.active = true;
    facing = dir;
    clock = (clock + dt) % 6.65;
    const gain = settings.strength ?? 1;
    const rate = reset || dt <= 0 ? 0 : 1/dt;
    const down = clamp((prevY-m.pelvis[1])*rate,-.7,.7);
    const pitch = clamp((m.spine-prevAngle)*rate,-2,2) + turn * 2;
    const left = clamp((m.arm.l[0]-prevL)*rate,-5,5);
    const right = clamp((m.arm.r[0]-prevR)*rate,-5,5);
    const separation = m.foot.l.ballZ-m.foot.r.ballZ;
    const pressure = Math.max(m.foot.l.low,m.foot.r.low);
    const enable = (on?: boolean) => on === false ? 0 : gain;
    state.brim = enable(settings.hat)*brim(-1.4*pitch + 3*down,dt,reset);
    state.tip = enable(settings.tip)*tip(-20*pitch + 22*down - 12*separation,dt,reset);
    state.hair = enable(settings.hair)*hair(-7*pitch + 17*down,dt,reset);
    state.hem = enable(settings.hem)*hem(-10 - 20*pitch + 16*separation,dt,reset);
    state.lift = enable(settings.hem)*lift(115*clamp(pressure,0,.55) - 17*down,dt,reset);
    state.badge = enable(settings.badge)*badge(5*pitch + 9*separation - 3*down,dt,reset);
    state.near = enable(settings.cuffs)*near(-6*left,dt,reset);
    state.far = enable(settings.cuffs)*far(-6*right,dt,reset);
    state.handL = enable(settings.wrists)*handL(3*left,dt,reset);
    state.handR = enable(settings.wrists)*handR(3*right,dt,reset);
    const blink = (at: number) => smooth((clock-at)/.055) * (1-smooth((clock-at-.068)/.09));
    state.blink = settings.eyes === false ? 0 : blink(1.13)+blink(4.97);
    state.gaze = settings.eyes === false ? 0 : smooth((clock-1.22)/.09)*(1-smooth((clock-2.19)/.16));
    prevL=m.arm.l[0]; prevR=m.arm.r[0]; prevY=m.pelvis[1]; prevAngle=m.spine;
  };
  return { state, update };
};

export const createJayLook = (box: HTMLElement, art: JayArt, rest: Pose, settings: FollowSettings = {}): JayLook => {
  const follow = makeFollow(settings);
  const fx = follow.state;
  const doc = box.ownerDocument;
  const win = doc.defaultView;
  if (!win) throw new Error("Jay's box is not in a window");
  const canvas = doc.createElement("canvas");
  canvas.className = "jay";
  canvas.setAttribute("aria-hidden", "true");
  const cssW = VIEW.w * JAY_PX_PER_UNIT;
  const cssH = VIEW.h * JAY_PX_PER_UNIT;
  canvas.style.width = `${f1(cssW)}px`;
  canvas.style.height = `${f1(cssH)}px`;
  canvas.style.transformOrigin = `${f1((JAY_ANCHOR.x - VIEW.x) * JAY_PX_PER_UNIT)}px 0px`;
  const shown = canvas.getContext("2d");
  if (!shown) throw new Error("no 2D canvas for Jay");
  // What he is painted on: his canvas, or for a pick the pick canvas (partAt).
  let ctx: CanvasRenderingContext2D = shown;
  // The pick canvas: detached, read on the CPU. Picking on his own canvas read it back from the
  // GPU on every move of the glove over him, three paints a move (owner, 2026-12-27: Chrome's
  // "multiple readback operations using getImageData" warning, and a slow lab).
  let pick: CanvasRenderingContext2D | null = null;
  box.appendChild(canvas);

  const byId = new Map<string, Art>();
  const index = (a: Art) => {
    if (a.id) byId.set(a.id, a);
    if (a.tag === "g") a.kids.forEach(index);
  };
  index(art.art);
  const part = (id: string): Art & { tag: "g" } => {
    const a = byId.get(id);
    if (!a || a.tag !== "g") throw new Error(`Jay's art has no ${id}`);
    return a;
  };
  const top = art.art as Art & { tag: "g" };
  const legFar = part("leg-far");
  const legNear = part("leg-near");
  const body = top.kids.filter((k) => k !== legFar && k !== legNear);
  const arm = part("arm-near");
  part("slot-hand-near");
  part("hat-group");
  part("head");

  // Canvas gradients, made once in unit (bounding-box) space; the far side's are darker copies.
  const made = new Map<string, CanvasGradient>();
  const gradient = (id: string, shade: number): CanvasGradient | null => {
    const key = `${id}:${shade}`;
    const hit = made.get(key);
    if (hit) return hit;
    const g = art.grads.get(id);
    if (!g) return null;
    const [a = 0, b = 0, c = 0, d = 0] = g.v;
    const cg = g.radial ? ctx.createRadialGradient(a, b, 0, a, b, c) : ctx.createLinearGradient(a, b, c, d);
    for (const s of g.stops) cg.addColorStop(clamp(s.at), rgba(s.color, s.opacity, shade));
    made.set(key, cg);
    return cg;
  };

  type Pass = { warp: (p: Pt) => Pt; shade: number; style: Style };
  const BASE: Style = { fill: "#000000", stroke: null, width: 1, cap: "butt", join: "miter", rule: "nonzero", alpha: 1 };
  const ident = (p: Pt): Pt => p;
  const trace = (segs: readonly Seg[], warp: (p: Pt) => Pt): [number, number, number, number] => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const at = (p: Pt): Pt => {
      const q = warp(p);
      x0 = Math.min(x0, q[0]);
      y0 = Math.min(y0, q[1]);
      x1 = Math.max(x1, q[0]);
      y1 = Math.max(y1, q[1]);
      return q;
    };
    ctx.beginPath();
    for (const s of segs) {
      if (s.c === "Z") ctx.closePath();
      else if (s.c === "M") {
        const p = at(s.p[0] ?? [0, 0]);
        ctx.moveTo(p[0], p[1]);
      } else {
        const a = at(s.p[0]!), b = at(s.p[1]!), c = at(s.p[2]!);
        ctx.bezierCurveTo(a[0], a[1], b[0], b[1], c[0], c[1]);
      }
    }
    return [x0, y0, x1 - x0, y1 - y0];
  };
  /** A paint at a shade: its colour string, or its gradient's id. Worked out once each (hundreds of fills a frame). */
  const paints = new Map<string, { color: string } | { url: string }>();
  const paintOf = (p: string, shade: number) => {
    const key = `${p}|${shade}`;
    let v = paints.get(key);
    if (!v) {
      const url = /^url\(#(.+)\)$/.exec(p)?.[1];
      v = url ? { url } : { color: dark(p, shade) };
      paints.set(key, v);
    }
    return v;
  };
  const paint = (p: Paint, box4: [number, number, number, number], shade: number, op: "fill" | "stroke", rule: CanvasFillRule) => {
    if (!p) return;
    const v = paintOf(p, shade);
    if ("color" in v) {
      if (op === "fill") {
        ctx.fillStyle = v.color;
        ctx.fill(rule);
      } else {
        ctx.strokeStyle = v.color;
        ctx.stroke();
      }
      return;
    }
    const g = gradient(v.url, shade);
    const [x, y, w, h] = box4;
    if (!g || !(w > 1e-6 && h > 1e-6)) return;
    // The path is fixed where it was traced; the gradient is laid out over its bounding box.
    ctx.save();
    ctx.transform(w, 0, 0, h, x, y);
    if (op === "fill") {
      ctx.fillStyle = g;
      ctx.fill(rule);
    } else {
      ctx.lineWidth /= Math.sqrt(w * h);
      ctx.strokeStyle = g;
      ctx.stroke();
    }
    ctx.restore();
  };
  // Picking (the lab's flags): each part painted flat in its own colour, (index + 1) × 9 in red.
  let picking = false;
  let farPass = false;
  const parts: JayPart[] = [];
  const pickColour = () => {
    const top = parts[parts.length - 1];
    return `rgb(${top ? (JAY_PARTS.indexOf(top) + 1) * 9 : 250},0,0)`;
  };
  const enter = (part: JayPart | undefined) => {
    if (part) parts.push(farPass ? FAR_OF[part] ?? part : part);
    return part !== undefined;
  };
  const shape = (segs: readonly Seg[], style: Style, pass: { warp: (p: Pt) => Pt; shade: number }) => {
    if (picking) {
      if (style.alpha < 1 || (!style.fill && !style.stroke)) return;
      trace(segs, pass.warp);
      ctx.globalAlpha = 1;
      ctx.fillStyle = ctx.strokeStyle = pickColour();
      ctx.lineWidth = style.width;
      if (style.fill) ctx.fill(style.rule);
      if (style.stroke) ctx.stroke();
      return;
    }
    const b = trace(segs, pass.warp);
    ctx.globalAlpha = style.alpha;
    ctx.lineWidth = style.width;
    ctx.lineCap = style.cap;
    ctx.lineJoin = style.join;
    paint(style.fill, b, pass.shade, "fill", style.rule);
    paint(style.stroke, b, pass.shade, "stroke", style.rule);
  };

  // Per-frame rig state the hooks read.
  const rig = {
    sleeve: { shoulder: 0, elbow: 0, k: 0, extra: [0, 0] as Pt },
    head: 0,
    hat: 0,
    badge: 0,
    cloth: ident as (p: Pt) => Pt,
    tip: ident as (p: Pt) => Pt,
    bend: ident as (p: Pt) => Pt,
    hand: { at: [231, 760] as Pt, deg: 0 },
    pin: true,
  };
  const rotAbout = (deg: number, px: number, py: number) => {
    ctx.translate(px, py);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.translate(-px, -py);
  };
  /** Each part's own motion: a transform before its children, and the warp they inherit. */
  const hook = (id: string, pass: Pass): Pass | null => {
    switch (id) {
      case "arm-near":
        ctx.translate(rig.sleeve.extra[0], rig.sleeve.extra[1]);
        rotAbout(rig.sleeve.shoulder, 205, 497);
        return { ...pass, warp: rig.bend };
      case "slot-hand-near":
        ctx.translate(rig.hand.at[0], rig.hand.at[1]);
        rotAbout(rig.hand.deg, 0, 0);
        ctx.translate(-231, -760);
        return { ...pass, warp: ident };
      case "robe-back":
        return { ...pass, warp: rig.cloth };
      case "head":
        rotAbout(rig.head, 222, 377);
        return pass;
      case "slot-hair":
        if (fx.active) rotAbout(fx.hair * .24, 222, 292);
        return pass;
      case "slot-eye":
        if (fx.active) {
          ctx.translate(290 + fx.gaze*2.2, 279 + fx.gaze*3.1);
          ctx.scale(1 + .35*fx.blink, 1 - .94*fx.blink);
          ctx.translate(-290,-279);
        }
        return pass;
      case "hat-group":
        rotAbout(rig.hat, 198, 230);
        return pass;
      case "slot-hat-crown":
      case "slot-hat-outline":
        return { ...pass, warp: rig.tip };
      case "slot-hat-star-pin":
        return rig.pin ? pass : null;
      case "slot-badge-profile":
      case "slot-badge-lanyard":
        rotAbout(rig.badge, 290, 520);
        return pass;
      default:
        return pass;
    }
  };
  /** A part's style over its parent's: fixed by the art, so merged once per part, not each frame. */
  const merged = new WeakMap<Style, WeakMap<Art, Style>>();
  const styleIn = (parent: Style, a: Art): Style => {
    let byArt = merged.get(parent);
    if (!byArt) merged.set(parent, (byArt = new WeakMap()));
    let style = byArt.get(a);
    if (!style) byArt.set(a, (style = { ...parent, ...a.style }));
    return style;
  };
  const drawArt = (a: Art, pass: Pass): void => {
    const style = styleIn(pass.style, a);
    if (a.tag === "path") {
      shape(a.segs, style, pass);
      return;
    }
    ctx.save();
    const named = enter(PART_OF_ART[a.id]);
    const next = hook(a.id, { ...pass, style });
    if (next) {
      ctx.translate(a.at[0], a.at[1]);
      if (a.clip) {
        const clip = art.clips.get(a.clip);
        if (clip) {
          trace(clip, next.warp);
          ctx.clip();
        }
      }
      for (const k of a.kids) drawArt(k, next);
    }
    if (named) parts.pop();
    ctx.restore();
  };

  // Legs: drawn fresh each frame from the IK joints, in his own paints.
  const topStyle: Style = { ...BASE, ...top.style };
  const legStyle = (over: Partial<Style>): Style => ({ ...topStyle, ...over });
  const drawLeg = (near: boolean, hip: Pt, f: Measure["foot"]["l"], rf: Measure["foot"]["l"], walking: boolean, pose: Pose, slope: number) => {
    const fac = 1;
    const shade = near ? 0 : 0.12;
    const angle = (f.pitch - (walking ? 0.45 : rf.pitch)) * DEG;
    const flex = clamp(-(f.pitch - f.toe - (rf.pitch - rf.toe)) * DEG, -45, 15);
    const local = (p: Pt): Pt => {
      const wt = smooth((p[0] - 24) / 68);
      return rot2(mul2(around(p, [54, 51], flex * wt), fac), angle);
    };
    let maxY = -Infinity;
    // A Bezier control point need not lie on the sole. Sample the
    // drawn curve after the hinge warp to avoid hovering on toe-off.
    let a = 0;
    for (const seg of FOOT) {
      if (seg.c === "M") a = local(seg.p[0]!)[1];
      if (seg.c !== "C") continue;
      const b = local(seg.p[0]!)[1], c = local(seg.p[1]!)[1], end = local(seg.p[2]!)[1];
      maxY = Math.max(maxY, a, end);
      if (Math.max(b, c) > maxY) for (let j = 1; j < 24; j++) {
        const t = j / 24, u = 1 - t;
        maxY = Math.max(maxY, u*u*u*a + 3*u*u*t*b + 3*u*t*t*c + t*t*t*end);
      }
      a = end;
    }
    const contact = jayFootContact(f.ballZ, f.low, JAY_ANCHOR.x - top.at[0]);
    const grade = Math.atan(slope) * DEG;
    const ankle = around([contact[0] - local([54, walking ? 68 : 51])[0], contact[1] - maxY], contact, grade);
    // Retain the projected knee's longitudinal and lateral position in
    // the hip-to-ankle frame. The shoe has a different pivot from the rig.
    const legSide = near ? "l" : "r";
    const knee = walking ? projectKnee(hip, ankle, pose, legSide) : solveKnee(hip, ankle);
    const calfLen = Math.hypot(...sub2(ankle, knee));
    const topAt = mix2(knee, ankle, 1 - Math.min(62 / calfLen, 0.8));
    const [wH, wK, wS] = [29, 26, 27];
    const n1 = normal2(hip, knee);
    const n2 = normal2(knee, ankle);
    const nk = norm2(add2(n1, n2));
    const hl = add2(hip, mul2(n1, wH));
    const hr = add2(hip, mul2(n1, -wH));
    const kl = add2(knee, mul2(nk, wK));
    const kr = add2(knee, mul2(nk, -wK));
    const sl = add2(topAt, mul2(n2, wS));
    const sr = add2(topAt, mul2(n2, -wS));
    const pass = { warp: ident, shade };
    const d = (segs: Seg[], st: Partial<Style>) => shape(segs, legStyle(st), pass);
    parts.push(near ? "legNear" : "legFar");
    d(pathOf().M(hl).L(mix2(hl, kl, 0.74)).Q(kl, mix2(kl, sl, 0.4)).L(sl).L(sr).L(mix2(sr, kr, 0.6)).Q(kr, mix2(kr, hr, 0.27)).L(hr).Z().segs, { fill: "url(#skin)", width: 7.4 });
    const hairs = pathOf();
    for (const [a, b, nn, spots] of [
      [hip, knee, n1, [[0.63, -0.47], [0.78, 0.44], [0.91, -0.17]]],
      [knee, topAt, n2, [[0.16, 0.37], [0.48, -0.48], [0.78, 0.2]]],
    ] as const) {
      for (const [t, across] of spots) {
        const at = add2(mix2(a, b, t), mul2(nn, wK * across));
        const end = add2(at, mul2(norm2(sub2(b, a)), near ? 7 : 5));
        hairs.M(at).Q(add2(mix2(at, end, 0.5), mul2(nn, 1.1)), end);
      }
    }
    shape(hairs.segs, legStyle({ fill: null, stroke: near ? "#a06943" : "#845231", width: near ? 3.8 : 3.2, cap: "round" }), { warp: ident, shade: 0 });
    // The old canvas hid the raw hip cuts inside the robe. Give each
    // exposed thigh its own checkered cuff in the same plane as its leg.
    const axis = norm2(sub2(knee, hip));
    const cuff = (x: number, y: number): Pt =>
      add2(hip, add2(mul2(n1, x), mul2(axis, y)));
    const shorts = pathOf().M(cuff(-38, -26)).Q(cuff(0, -42), cuff(38, -26))
      .L(cuff(42, 45)).Q(cuff(0, 54), cuff(-42, 45)).Z().segs;
    d(shorts, { fill: "#262037", width: 7 });
    ctx.save();
    trace(shorts, ident);
    ctx.clip();
    const checks = pathOf();
    for (let row = 0; row < 4; row++) {
      for (let col = row % 2; col < 4; col += 2) {
        const x = 21 * col - 42, y = 21 * row - 34;
        checks.M(cuff(x, y)).L(cuff(x + 21, y)).L(cuff(x + 21, y + 21)).L(cuff(x, y + 21)).Z();
      }
    }
    d(checks.segs, { fill: "#fffaf3", stroke: null });
    ctx.restore();
    d(shorts, { fill: null, width: 7 });
    const w = (q: Pt): Pt => add2(ankle, rot2(local(q), grade));
    const first = FOOT[0]?.p[0] ?? [0, 0];
    const last = FOOT[FOOT.length - 1];
    const left = w(first);
    const right = w(last?.p[last.p.length - 1] ?? [0, 0]);
    const slc = add2(mix2(sl, left, 0.57), mul2(n2, (3 * Math.abs(flex)) / 39));
    const src = mix2(sr, right, 0.57);
    const sock = pathOf().M(sl).Q(slc, left).path(FOOT.slice(1), w).Q(src, sr).Z().segs;
    parts.push(near ? "footNear" : "footFar");
    shape(sock, legStyle({ fill: "url(#sock)", width: 8.2 }), pass);
    ctx.save();
    trace(sock, ident);
    ctx.clip();
    const bands = pathOf();
    for (const [a, b] of [[0.1, 0.31], [0.47, 0.68]] as const) bands.M(mix2(sl, left, a)).L(mix2(sr, right, a)).L(mix2(sr, right, b)).L(mix2(sl, left, b)).Z();
    d(bands.segs, { fill: near ? "#f3268d" : "#db1f79", stroke: null });
    ctx.restore();
    shape(FOOT_SHINE, legStyle({ fill: "url(#sock-shine)", stroke: null }), { warp: w, shade: 0 });
    shape(FOOT_LINE, legStyle({ fill: null, width: 4.3 }), { warp: w, shade: 0 });
    const fold = clamp(Math.abs(flex) / 39);
    if (fold > 0.06) shape(BALL_FOLD, legStyle({ fill: null, stroke: near ? "#b75185" : "#9d4070", width: 3 + 1.7 * fold, alpha: 0.25 + 0.5 * fold }), { warp: w, shade: 0 });
    parts.length -= 2;
  };

  const r = measure(rest);
  const scale = WORLD_SCALE;
  const sleeveBend = (shoulder: number, elbow: number, k: number, amp: number, extra: Pt, target?: Pt, weight = 1) => {
    const pivot: Pt = [209, 620];
    const lag = Math.sin(k - 0.88) * amp;
    const cuff = Math.sin(k - 1.42) * amp;
    const natural = (p: Pt): Pt => {
      const q = smooth((p[1] - 548) / 222);
      const edge = clamp((p[0] - 205) / 105, -1, 1);
      const a = around(p, pivot, elbow * smooth((p[1] - 555) / 155));
      if (fx.active) {
        const drag = extra[0] ? fx.far : fx.near;
        return [a[0]+q*q*drag, a[1]-q*q*(Math.abs(drag)*.53+edge*drag*.43)];
      }
      const dx = 22 * q * q * lag + 11 * q * q * amp * Math.sin(k - 1.6 * q + edge * 1.3);
      const dy = q * q * (17 * cuff * edge - 13 * amp + 17 * amp * Math.sin(k - 1.1 + edge * 2.3));
      return [a[0] + dx, a[1] + dy];
    };
    const delta = target ? mul2(sub2(around(sub2(target, extra), [205, 497], -shoulder), natural([231, 760])), weight) : [0, 0] as Pt;
    const bend = (p: Pt): Pt => add2(natural(p), mul2(delta, smooth((p[1] - 548) / (760 - 548))));
    rig.bend = bend;
    rig.hand = { at: bend([231, 760]), deg: elbow + (fx.active ? (extra[0] ? fx.handR : fx.handL) : 0) };
    rig.sleeve = { shoulder, elbow, k, extra };
  };

  let k = 0;
  let amp = 0.25;
  let placed = "";
  let faced: -1 | 1 | 0 = 0;
  let dpr = 0;
  let drawn: { head: number; lean: number } | null = null;
  const paintFrame = (pose: Pose, facing: -1 | 1, motion: string, dt: number, grip?: Parameters<JayLook["draw"]>[4], kick?: Parameters<JayLook["draw"]>[5], slopes?: Slopes, fabric?: FabricState): void => {
    {
      const ratio = Math.min(4, Math.max(1, win.devicePixelRatio || 1));
      if (ratio !== dpr) {
        dpr = ratio;
        canvas.width = Math.ceil(cssW * dpr);
        canvas.height = Math.ceil(cssH * dpr);
      }
      const [targetAmp, hz] = CLOTH[motion] ?? [0.6, 1];
      amp += (targetAmp - amp) * clamp(dt * 6);
      k += dt * hz * 2 * Math.PI;
      if (facing !== faced) {
        faced = facing;
        canvas.style.transform = facing < 0 ? "scaleX(-1)" : "";
      }
      rig.pin = facing > 0; // the star pin is on his hat's right side only
      const m = measure(pose);
      // The slipper is drawn from its lowest point. During the V2 heel
      // rocker the ball is above the floor while the heel is still down.
      if (motion === "walk") for (const s of ["l", "r"] as const) {
        const foot = m.foot[s];
        foot.low -= heelLength * Math.sin(Math.max(0, -foot.toe));
      }
      if (!picking && (dt > 0 || !fx.active || motion !== "walk")) follow.update(m,dt,facing);
      if (fabric && settings.cuffs !== false) {
        fx.near = fabric.sides[0].cuff * (settings.strength ?? 1);
        fx.far = fabric.sides[1].cuff * (settings.strength ?? 1);
      }
      const hipX = (m.pelvis[0] - r.pelvis[0]) * scale;
      const bob = -(m.pelvis[1] - r.pelvis[1]) * scale;
      const lean = soft(wrap(m.spine - r.spine) * DEG, 15, 0.4);
      rig.cloth = (p: Pt): Pt => {
        const q = smooth((p[1] - 500) / 440);
        const edge = clamp((p[0] - 222) / 142, -1, 1);
        const front = Math.max(0, edge);
        const back = Math.max(0, -edge);
        if (fabric && settings.hem !== false) {
          const [dx, dy] = clothPoint(fabric, (p[1] - 500) / 440, edge);
          const gain = 1.15 * (settings.strength ?? 1);
          const free = smooth((p[1] - 819) / 123);
          const trail = free * (27 + 39 * fabric.energy) * gain;
          return [p[0] + dx * gain * (.25 + .75 * free) - trail, p[1] + dy * gain * (.38 + .62 * free) - trail * 0.14];
        }
        if (fx.active) {
          const sway = fx.hem*q*q;
          return [p[0]+sway,p[1]-q*q*(fx.lift*(.69+.31*front)+sway*.25*edge)];
        }
        const liftFront = amp * (23 + 30 * Math.sin(k - 1) + 12 * Math.sin(2 * k - 0.35));
        const liftBack = amp * (21 - 30 * Math.sin(k - 1.6) + 12 * Math.sin(2 * k - 1.4));
        const sway = amp * (-12 + 32 * Math.sin(k - 1.15 * q) + 9 * Math.sin(2 * k - 1.5 * q));
        const wave = amp * 17 * Math.sin(k - 2.4 * q + 2.7 * edge);
        const dx = q * q * (sway + wave * edge + edge * amp * (16 + 14 * Math.sin(k - 1.7 + edge)));
        const dy = q * q * (-front * front * liftFront - back * back * liftBack + amp * 10 * Math.sin(2 * k - 1.5 + edge * 3.4) + 14 * amp * (1 - edge * edge));
        return [p[0] + dx, p[1] + dy];
      };
      rig.head = wrap(m.head - r.head) * DEG;
      drawn = { head: rig.head, lean };
      rig.hat = fx.active ? fx.brim : 1.3 * amp * Math.sin(2 * k - 1.02);
      const hx = fx.active ? fx.tip : amp * (14 * Math.sin(2 * k - 1.26) + 8 * Math.sin(k - 0.7));
      const hy = fx.active ? -.52 * fx.tip : amp * (2 + 3 * Math.cos(2 * k - 1.08));
      rig.tip = (p: Pt): Pt => {
        const q = smooth((155 - p[1]) / 125);
        return [p[0] + hx * q, p[1] + hy * q];
      };
      rig.badge = fx.active ? fx.badge : -6 * amp * Math.sin(k - 0.6);

      const s = canvas.width / VIEW.w;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.setTransform(s, 0, 0, s, -VIEW.x * s, -VIEW.y * s);
      ctx.translate(top.at[0], top.at[1]);
      const walking = motion === "walk";
      const legSpace = ctx.getTransform();
      ctx.translate(hipX, bob);
      rotAbout(lean, 223, 843);
      const base: Pass = { warp: ident, shade: 0, style: topStyle };
      const armAngles = (side: Side): [number, number] => {
        const [up, el] = m.arm[side];
        const [rup, rel] = r.arm[side];
        // Arm angles are measured in world space. The robe parent has
        // already rotated, so remove that rotation once for the sleeves.
        return [-wrap(up - rup) * DEG - lean, -wrap(el - rel) * DEG];
      };
      // The far sleeve first, darker and behind the robe; then the rest in the art's order.
      const localGrip = grip ? around(
        [JAY_ANCHOR.x - top.at[0] + grip.x / JAY_PX_PER_UNIT - hipX, GROUND - grip.y / JAY_PX_PER_UNIT - bob],
        [223, 843], -lean,
      ) : undefined;
      const [fs, fe] = armAngles("r");
      sleeveBend(fs, fe, k + Math.PI, amp, [22, -8], grip?.nearOnly ? undefined : localGrip, grip ? 1 - smooth((grip.progress - 0.48) / 0.18) : 0);
      farPass = true;
      drawArt(arm, { ...base, shade: 0.14 });
      farPass = false;
      for (const a of body) {
        if (a === arm) {
          const [ns, ne] = armAngles("l");
          sleeveBend(ns, ne, k, amp, [0, 0], localGrip, grip ? 1 - smooth((grip.progress - 0.6) / 0.18) : 0);
        }
        drawArt(a, base);
        if (a.id === "robe-back") {
          // The lining and trim pass behind both thighs. Return to the
          // world-aligned leg space so torso lean cannot move the feet.
          ctx.save();
          ctx.setTransform(legSpace);
          drawLeg(false, [(walking ? 256 : 241) + hipX, 850 + bob], m.foot.r, r.foot.r, walking, pose, slopes?.r ?? 0);
          drawLeg(true, [(walking ? 232 : 205) + hipX, 843 + bob], m.foot.l, r.foot.l, walking, pose, slopes?.l ?? 0);
          ctx.restore();
          // Only repaint the fitted waist. Clip the coat, never a leg:
          // a strong gust can move the outline away from a raised thigh.
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(-100, 740);
          ctx.lineTo(410, 740);
          ctx.lineTo(410, 800);
          ctx.bezierCurveTo(295, 808, 263, 907, 120, 900);
          ctx.lineTo(-100, 900);
          ctx.closePath();
          ctx.clip();
          drawArt(a, base);
          ctx.restore();
        }
      }
      // Small contact rays, painted within Jay's existing canvas, not a page mutation.
      // This indicates the physical gesture, not a successful authority reply.
      const hitTime = (kick?.progress ?? 0) * PORTAL_KICK.total;
      if (!picking && kick && kick.spark !== false && hitTime >= PORTAL_KICK.contact && hitTime < PORTAL_KICK.commit + 50) {
        const fade = 1 - smooth((hitTime - PORTAL_KICK.commit) / 50);
        ctx.save();
        ctx.setTransform(s, 0, 0, s, -VIEW.x * s, -VIEW.y * s);
        ctx.translate(JAY_ANCHOR.x + kick.x / JAY_PX_PER_UNIT, JAY_ANCHOR.y + kick.y / JAY_PX_PER_UNIT);
        ctx.globalAlpha = fade;
        ctx.lineCap = "round";
        ctx.strokeStyle = "#f28e16";
        ctx.lineWidth = 9;
        for (const angle of [-1.2, -0.38, 0.4, 1.2]) {
          ctx.beginPath();
          ctx.moveTo(Math.cos(angle) * 15, Math.sin(angle) * 15);
          ctx.lineTo(Math.cos(angle) * 40, Math.sin(angle) * 40);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
  };
  let lastDraw: { pose: Pose; facing: -1 | 1; motion: string; grip: Parameters<JayLook["draw"]>[4]; kick: Parameters<JayLook["draw"]>[5]; slopes: Slopes | undefined; fabric?: FabricState } | null = null;
  return {
    el: canvas,
    place(w, h, offset = { x: 0, y: 0 }) {
      const s = `${w}x${h}x${f1(offset.x)}x${f1(offset.y)}`;
      if (s === placed) return;
      placed = s;
      canvas.style.left = `${f1(w / 2 + offset.x - (JAY_ANCHOR.x - VIEW.x) * JAY_PX_PER_UNIT)}px`;
      canvas.style.top = `${f1(h + offset.y - (JAY_ANCHOR.y - VIEW.y) * JAY_PX_PER_UNIT)}px`;
    },
    draw(pose, facing, motion, dt, grip, kick, slopes, fabric) {
      lastDraw = { pose, facing, motion, grip, kick, slopes, fabric };
      paintFrame(pose, facing, motion, dt, grip, kick, slopes, fabric);
    },
    angles: () => drawn,
    partAt(clientX, clientY) {
      if (!lastDraw) return null;
      const box = canvas.getBoundingClientRect();
      if (clientX < box.left || clientX >= box.right || clientY < box.top || clientY >= box.bottom || box.width <= 0) return null;
      // Mirrored when he faces left (scaleX(-1) about his anchor): the canvas's own x runs the other way.
      const u = (faced < 0 ? box.right - clientX : clientX - box.left) / box.width;
      const v = (clientY - box.top) / box.height;
      const px = Math.min(canvas.width - 1, Math.floor(u * canvas.width));
      const py = Math.min(canvas.height - 1, Math.floor(v * canvas.height));
      const { pose, facing, motion, grip, kick, slopes, fabric } = lastDraw;
      if (!pick) pick = doc.createElement("canvas").getContext("2d", { willReadFrequently: true });
      if (!pick) return null;
      if (pick.canvas.width !== canvas.width || pick.canvas.height !== canvas.height) { pick.canvas.width = canvas.width; pick.canvas.height = canvas.height; }
      picking = true;
      ctx = pick;
      let found: JayPart | null = null;
      try {
        paintFrame(pose, facing, motion, 0, grip, kick, slopes, fabric);
        // The nearest solid pixel within 2 px: an edge is a blend of two colours, or of one and nothing.
        const data = pick.getImageData(Math.max(0, px - 2), Math.max(0, py - 2), 5, 5).data;
        let best = Infinity;
        for (let i = 0; i < data.length; i += 4) {
          const red = data[i] ?? 0, alpha = data[i + 3] ?? 0;
          if (alpha < 250 || red % 9 !== 0 || red === 0) continue;
          const at = i / 4, d = Math.hypot((at % 5) - 2, Math.floor(at / 5) - 2);
          const part = JAY_PARTS[red / 9 - 1];
          if (part && d < best) { best = d; found = part; }
        }
      } finally {
        picking = false;
        ctx = shown;
      }
      if (!found) return null;
      // The parts it is in, from the art's nesting (a far part keeps its side).
      const chain: JayPart[] = [found];
      const within: Partial<Record<JayPart, JayPart>> = {
        hatStar: "hat", hair: "head", face: "head", ear: "head", eyebrow: "head", eye: "head", mustache: "head", mouth: "head", goatee: "head",
        hem: "robe", handNear: "armNear", cuffNear: "armNear", handFar: "armFar", cuffFar: "armFar", footNear: "legNear", footFar: "legFar",
      };
      for (let p = within[found]; p; p = within[p]) chain.push(p);
      return chain;
    },
    destroy() {
      canvas.remove();
    },
  };
};
