// Jay posed live: the driver picks the lab's motions from the wizard's state, and his rig is
// read from his own SVG and painted each frame on one canvas, with finite geometry.
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { JAY_HEIGHT_PX, JAY_M_PER_PX, JAY_GRIP_PX, jayFootContact, PORTAL_KICK, portalKickPose, footHeight, JAY_PX_PER_UNIT, createJayDriver, jayBody, createJayLook, jayRest, makeMovement, makeRig, parsePath, pathD, readJayArt, type ClipData, type JayInput } from "../src/jay/index.js";

const clips = JSON.parse(readFileSync(new URL("../../../apps/extension/assets/jay/clips.json", import.meta.url), "utf8")) as ClipData;
const svg = readFileSync(new URL("../../../apps/extension/assets/jay/jay-profile.svg", import.meta.url), "utf8");
const movement = makeMovement(makeRig(clips));
type DomWindow = Parameters<typeof readJayArt>[0];
const speeds = () => ({ walkSpeed: 220, runSpeed: 290, sprintSpeed: 420, jumpSpeed: 720, maxFallSpeed: 1100 });
const still: JayInput = { contact: "ground", side: 0, vx: 0, vy: 0, facing: 1, posture: "stand", locomotion: "walk", carrying: false, airJumpsLeft: 1, dropping: false, climb: null, ledge: null };
const run = (inputs: readonly Partial<JayInput>[], frames = 6) => {
  const d = createJayDriver(movement, speeds);
  let f = d.step(still, 1 / 60);
  for (const i of inputs) for (let k = 0; k < frames; k++) f = d.step({ ...still, ...i }, 1 / 60);
  return f;
};

describe("Jay's driver", () => {
  it.each([
    ["idle", [{}]],
    ["walk", [{ vx: 150 }]],
    ["run", [{ vx: 290 }]],
    ["sprint", [{ vx: 420, locomotion: "sprint" }]],
    ["crouch", [{ posture: "crouch" }]],
    ["crouchwalk", [{ posture: "crouch", vx: 120 }]],
    ["slide", [{ locomotion: "slide", vx: 300 }]],
    ["jump", [{ contact: "air", vy: -500 }]],
    ["double", [{ contact: "air", vy: -500 }, { contact: "air", vy: -600, airJumpsLeft: 0 }]],
    ["walljump", [{ contact: "wall", side: 1 }, { contact: "air", vy: -500 }]],
    ["wallslide", [{ contact: "wall", side: -1, vy: 100 }]],
    ["hang", [{ contact: "ledge", side: 1, ledge: { dx: 8, dy: 46 } }]],
    ["climb", [{ contact: "ledge", side: 1, ledge: { dx: 8, dy: 46 } }, { climb: 0.5, ledge: { dx: 8, dy: 10 } }]],
    ["drop", [{}, { contact: "air", vy: 100, dropping: true }]],
  ] as const)("%s from the wizard's state", (motion, inputs) => {
    expect(run(inputs as readonly Partial<JayInput>[]).motion).toBe(motion);
  });

  it("lands into the jump's last keys, then stands", () => {
    const d = createJayDriver(movement, speeds);
    d.step({ ...still, contact: "air", vy: 400 }, 1 / 60);
    expect(d.step(still, 1 / 60).motion).toBe("jump");
    for (let k = 0; k < 20; k++) d.step(still, 1 / 60);
    expect(d.step(still, 1 / 60).motion).toBe("idle");
  });

  it("faces the wall he slides and the ledge he hangs from", () => {
    expect(run([{ contact: "wall", side: -1, facing: 1 }]).facing).toBe(-1);
    expect(run([{ contact: "ledge", side: 1, facing: -1, ledge: { dx: 8, dy: 46 } }]).facing).toBe(1);
  });

  it("hangs with his hands on the corner: his drawn feet move, the box doesn't", () => {
    const f = run([{ contact: "ledge", side: 1, ledge: { dx: 8, dy: 46 } }]);
    // The art uses a calibrated palm socket; the corner is 8 px ahead and 46 px up.
    expect(f.offset.x).toBeCloseTo(8 - JAY_GRIP_PX.x, 6);
    expect(f.offset.y).toBeCloseTo(JAY_GRIP_PX.y - 46, 6);
    const hand = Math.max(f.pose.hand_l[1], f.pose.hand_r[1]);
    expect(Math.abs(hand - 1.57)).toBeLessThan(0.08);
    expect(run([{ contact: "ledge", side: -1, facing: 1, ledge: { dx: 8, dy: 46 } }]).offset.x).toBeCloseTo(-(8 - JAY_GRIP_PX.x), 6);
    expect(run([{ vx: 200 }]).offset).toEqual({ x: 0, y: 0 });
  });

  it("steps by distance: his feet keep to the page", () => {
    // A planted foot moves back exactly as fast as he moves forward (lab metres at his drawn size),
    // at a walk and at a run: a gait timed by the clock matches one speed at most.
    for (const vx of [120, 300]) {
      const d = createJayDriver(movement, speeds);
      const zs = Array.from({ length: 60 }, () => d.step({ ...still, vx }, 1 / 60).pose.ball_l[2]);
      const slides = zs.slice(1).map((z, k) => (zs[k]! - z) / (1 / 60));
      const planted = slides.filter((v) => Math.abs(v - vx * JAY_M_PER_PX) < 0.15 * vx * JAY_M_PER_PX);
      expect(planted.length, `${vx} px/s`).toBeGreaterThan(8);
    }
  });

  it("has a drawn body 220 px tall on the box's feet", () => {
    expect(jayBody({ x: 10, y: 100, w: 54, h: 44 })).toEqual({ x: 10, y: 144 - JAY_HEIGHT_PX, w: 54, h: JAY_HEIGHT_PX });
  });

  it("resets to a fresh driver, including phase, mode and world filters", () => {
    const d = createJayDriver(movement, speeds);
    for (let k = 0; k < 253; k++) d.step({ ...still, vx: 220 }, 1 / 60);
    d.reset();
    expect(d.step({ ...still, vx: 220 }, 1 / 60)).toEqual(createJayDriver(movement, speeds).step({ ...still, vx: 220 }, 1 / 60));
  });

  it("continues a moving landing into the appropriate gait", () => {
    const d = createJayDriver(movement, speeds);
    d.step({ ...still, contact: "air", vy: 900 }, 1 / 60);
    expect(d.step({ ...still, vx: 420, locomotion: "sprint" }, 1 / 60).motion).toBe("sprint");
  });

  it("ends the climb on the standing root with planted feet", () => {
    const f = run([{ contact: "ledge", side: 1, ledge: { dx: 8, dy: 46 } }, { climb: 1, side: 1, ledge: { dx: -27, dy: 0 } }]);
    expect(Math.abs(f.offset.x) + Math.abs(f.offset.y)).toBeLessThan(1e-6);
    expect(Math.abs(Math.min(f.pose.ball_l[1], f.pose.ball_leaf_l[1]))).toBeLessThan(0.02);
  });

  it("gives finite poses at any frame time", () => {
    const d = createJayDriver(movement, speeds);
    for (const dt of [0, 1 / 240, 1 / 60, 0.1, 5, -1]) {
      const f = d.step({ ...still, vx: 220 }, dt);
      for (const v of Object.values(f.pose)) expect(v.every(Number.isFinite)).toBe(true);
    }
  });
});

describe("Jay's portal kick", () => {
  it("chambers, strikes the target at the shared contact time, plants the support foot and recovers", () => {
    const base = jayRest(movement);
    const goal = { z: 0.4, y: 0.17 };
    const chamber = portalKickPose(base, PORTAL_KICK.windup / PORTAL_KICK.total, goal, false);
    expect(footHeight(chamber, "l")).toBeGreaterThan(0.22);
    const hit = portalKickPose(base, PORTAL_KICK.contact / PORTAL_KICK.total, goal, false);
    expect(hit.ball_l[2]).toBeCloseTo(goal.z, 3);
    expect(hit.ball_l[1]).toBeCloseTo(goal.y, 3);
    expect(Math.abs(footHeight(hit, "r"))).toBeLessThan(0.035);
    const len = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((v, k) => v - b[k]!));
    expect(len(hit.thigh_l, hit.calf_l)).toBeCloseTo(len(base.thigh_l, base.calf_l), 6);
    expect(len(hit.calf_l, hit.foot_l)).toBeCloseTo(len(base.calf_l, base.foot_l), 6);
    expect(portalKickPose(base, 0, goal, false)).toEqual(base);
    expect(portalKickPose(base, 1, goal, false)).toEqual(base);
  });

  it.each([-1, 1] as const)("faces the link rather than mirroring the target incorrectly: %s", (facing) => {
    const d = createJayDriver(movement, speeds);
    for (let k = 0; k <= 26; k++) {
      const f = d.step({ ...still, kick: { dx: facing * 22, dy: -12, facing, progress: k / 26 } }, 0.01);
      expect(f.facing).toBe(facing);
      expect(f.motion).toBe("kick");
      expect(Object.values(f.pose).flat().every(Number.isFinite)).toBe(true);
    }
    expect(d.step(still, 1 / 60).motion).not.toBe("kick");
  });
});

describe("Jay in the world", () => {
  const M = JAY_M_PER_PX;
  const foot = (f: { pose: Record<string, readonly number[]> }, s: "l" | "r") => Math.min(f.pose[`ball_${s}`]![1]!, f.pose[`ball_leaf_${s}`]![1]!);
  const ahead = (f: { pose: Record<string, readonly number[]> }) => (f.pose.ball_l![2]! > f.pose.ball_r![2]! ? "l" : "r");
  const settle = (i: Partial<JayInput>, frames = 40) => run([i], frames);

  it("puts each foot on what's under it: flat ground leaves them be", () => {
    const flat = settle({ floor: () => 0 });
    const none = settle({});
    for (const s of ["l", "r"] as const) expect(foot(flat, s)).toBeCloseTo(foot(none, s), 6);
  });

  it("steps up onto a tilted surface ahead, and reaches down past an edge", () => {
    const up = settle({ floor: (dx) => (dx > 0 ? -8 : 0) });
    const f = ahead(up);
    expect(foot(up, f)).toBeGreaterThan(6 * M);
    // Past an edge (nothing ahead), the front foot reaches down; the back one stays planted.
    const edge = settle({ floor: (dx) => (dx > 0 ? null : 0) });
    expect(foot(edge, ahead(edge))).toBeLessThan(-0.05);
    expect(Math.abs(foot(edge, ahead(edge) === "l" ? "r" : "l"))).toBeLessThan(0.02);
    // Facing left, "ahead" is to his left on the page.
    const left = settle({ facing: -1, floor: (dx) => (dx < 0 ? null : 0) });
    expect(foot(left, ahead(left))).toBeLessThan(-0.05);
  });

  it("reaches for the surface he falls toward", () => {
    const free = settle({ contact: "air", vy: 900 }, 12);
    const near = settle({ contact: "air", vy: 900, floor: () => 12 }, 12);
    expect(Math.min(foot(near, "l"), foot(near, "r"))).toBeLessThan(Math.min(foot(free, "l"), foot(free, "r")) - 0.03);
    // Rising, or with nothing near, his legs are his own.
    const rising = settle({ contact: "air", vy: -400, floor: () => 12 }, 12);
    const risingFree = settle({ contact: "air", vy: -400 }, 12);
    expect(foot(rising, "l")).toBeCloseTo(foot(risingFree, "l"), 6);
  });

  it("sinks into a landing as hard as the fall, feet planted, and comes back up", () => {
    // The lowest his pelvis goes over a landing, and where it is after.
    const land = (vy: number) => {
      const d = createJayDriver(movement, speeds);
      for (let k = 0; k < 10; k++) d.step({ ...still, contact: "air", vy }, 1 / 60);
      const frames = Array.from({ length: 60 }, () => d.step(still, 1 / 60));
      const low = frames.reduce((a, f) => (f.pose.pelvis[1] < a.pose.pelvis[1] ? f : a));
      return { low, end: frames[59]! };
    };
    const hard = land(1100);
    const soft = land(200);
    expect(hard.low.pose.pelvis[1]).toBeLessThan(soft.low.pose.pelvis[1] - 0.04);
    for (const s of ["l", "r"] as const) expect(Math.abs(foot(hard.low, s))).toBeLessThan(0.02);
    expect(hard.end.pose.pelvis[1]).toBeCloseTo(settle({}, 61).pose.pelvis[1], 2);
  });

  it("pushing, he leans into it, not back: his speed flickers every other step against what he pushes (the owner's zombie lean)", () => {
    const lean = (vxs: readonly number[], i: Partial<JayInput> = {}) => {
      const d = createJayDriver(movement, speeds);
      let f = d.step({ ...still, ...i, vx: vxs[0]! }, 1 / 60);
      for (const vx of vxs) f = d.step({ ...still, ...i, vx }, 1 / 60);
      return f;
    };
    // At the game's ground acceleration (2,400 px/s², 40 px/s a frame): from rest, and down from 440.
    // Into a body that holds him to 60 px/s, the solver touching it only in the steps he moves.
    const flicker = [...Array(40).fill(300), ...Array(60).fill(0).map((_, k) => (k % 2 ? 60 : 300))];
    expect(lean(flicker).lean, "read as braking, it leaned him back").toBeLessThan(-0.05);
    const pushing = lean(flicker, { pushing: true });
    expect(pushing.lean).toBeGreaterThan(0.12);
    expect(pushing.lean).toBeLessThanOrEqual(0.22);
    // Against one he can't move at all (a strain), the same.
    expect(lean([...Array(40).fill(300), ...Array(60).fill(0).map((_, k) => (k % 2 ? 0 : 300))], { pushing: true }).lean).toBeGreaterThan(0.12);
    // In the air or on a wall, no push lean.
    expect(Math.abs(lean(Array(60).fill(0), { pushing: true, contact: "wall" }).lean)).toBeLessThan(0.002);
  });

  it("carrying at his limit, he leans into the load as into a push; with a light word, not at all (ADR-029 point 10)", () => {
    const lean = (i: Partial<JayInput>) => {
      const d = createJayDriver(movement, speeds);
      let f = d.step({ ...still, ...i, vx: 0 }, 1 / 60);
      for (let k = 0; k < 60; k++) f = d.step({ ...still, ...i, vx: 0 }, 1 / 60);
      return f.lean;
    };
    expect(lean({ carrying: true, load: 1 })).toBeCloseTo(lean({ pushing: true }), 6);
    expect(lean({ carrying: true, load: 0.5 })).toBeGreaterThan(0.05);
    expect(lean({ carrying: true, load: 0.5 })).toBeLessThan(lean({ carrying: true, load: 1 }));
    expect(Math.abs(lean({ carrying: true, load: 0 }))).toBeLessThan(0.002);
    expect(Math.abs(lean({ carrying: true, load: 1, contact: "wall" }))).toBeLessThan(0.002);
  });

  it("leans into a start and back from a stop", () => {
    const lean = (vxs: readonly number[], i: Partial<JayInput> = {}) => {
      const d = createJayDriver(movement, speeds);
      let f = d.step({ ...still, ...i, vx: vxs[0]! }, 1 / 60);
      for (const vx of vxs) f = d.step({ ...still, ...i, vx }, 1 / 60);
      return f;
    };
    // At the game's ground acceleration (2,400 px/s², 40 px/s a frame): from rest, and down from 440.
    expect(Math.abs(lean(Array(60).fill(200)).lean)).toBeLessThan(0.002); // steady: none (the start from rest has died away)
    expect(lean([...Array(30).fill(0), 40, 80, 120, 160, 200]).lean).toBeGreaterThan(0.08);
    expect(lean([...Array(30).fill(440), 400, 360, 320, 280, 240, 200]).lean).toBeLessThan(-0.08);
    expect(lean([...Array(30).fill(-440), -400, -360, -320], { facing: -1 }).lean).toBeLessThan(-0.05); // facing left, slowing down
    // In the pose (the air's pose doesn't hang on the gait): his upper body tips forward.
    const air = { contact: "air", vy: -300 } as const;
    const top = (f: ReturnType<typeof lean>) => f.pose.neck_01[2] - f.pose.pelvis[2];
    expect(top(lean([...Array(12).fill(0), 40, 80, 120, 160], air))).toBeGreaterThan(top(lean(Array(16).fill(160), air)) + 0.01);
  });

  it("puts his hands on the wall where it is", () => {
    const f = settle({ contact: "wall", side: 1, vy: 100, width: 54 });
    const reach = Math.max(f.pose.hand_l[2], f.pose.hand_r[2]);
    expect(reach).toBeCloseTo((54 / 2 + 2) * M, 2);
  });

  it("looks up at what's above him and down at what's below, ahead of him", () => {
    const tilt = (look: JayInput["look"]) => {
      const f = settle({ look }, 30);
      return f.pose.head_leaf[2] - f.pose.Head[2];
    };
    const level = tilt(null);
    expect(tilt({ dx: 120, dy: -260 })).toBeLessThan(level - 0.01);
    expect(tilt({ dx: 120, dy: -10 })).toBeGreaterThan(level + 0.01);
    expect(tilt({ dx: -120, dy: -260 })).toBeCloseTo(level, 6); // behind him: he doesn't turn
  });

  it("walking over a prop he looks at, his head lets go of it gently: no snap back as it passes under him", () => {
    // Owner, 2026-12-29: running over props on the floor, his head nodded down and snapped back at each.
    // The look alone: the same steps with and without it, so the gait's own head motion cancels.
    const angle = (f: { pose: Record<string, readonly number[]> }) => Math.atan2(f.pose.head_leaf![1]! - f.pose.Head![1]!, f.pose.head_leaf![2]! - f.pose.Head![2]!);
    const seeing = createJayDriver(movement, speeds);
    const blind = createJayDriver(movement, speeds);
    let last: number | null = null;
    let most = 0;
    let deepest = 0;
    for (let n = 0; n < 60; n++) {
      const dx = 160 - n * (290 / 60); // a floor word ahead, passing under him at run speed
      const turn = angle(seeing.step({ ...still, look: { dx, dy: -26 } }, 1 / 60)) - angle(blind.step(still, 1 / 60));
      if (last !== null) most = Math.max(most, Math.abs(turn - last));
      deepest = Math.max(deepest, Math.abs(turn));
      last = turn;
    }
    expect(deepest).toBeGreaterThan(0.1); // he does look down at it
    expect(most).toBeLessThan(0.025); // and never turns more than about 1.4° in a frame
  });

  it("pushing, a one-step dip in his speed doesn't change his gait (ADR-029 decision 6, amended: the gait reads a smoothed speed)", () => {
    // The push's contact reports only on the steps he moves: his speed can dip for a step.
    const d = createJayDriver(movement, speeds);
    const motions: string[] = [];
    for (let n = 0; n < 90; n++) {
      const f = d.step({ ...still, vx: n % 5 === 4 ? 110 : 290 }, 1 / 60);
      if (n >= 30) motions.push(f.motion);
    }
    expect(new Set(motions)).toEqual(new Set(["run"]));
    // He still slows into a walk once he really slows.
    let f = d.step({ ...still, vx: 150 }, 1 / 60);
    for (let k = 0; k < 30; k++) f = d.step({ ...still, vx: 150 }, 1 / 60);
    expect(f.motion).toBe("walk");
  });

  it("pushing props, his gait flickers between walk and run: his head's turn never adds up", () => {
    // Owner, 2026-12-29: walking into text at head height while pushing props with his feet, his head
    // tipped back and turned over. Each change of gait cross-faded from the last drawn pose, which
    // already held the head's turn, so every flicker turned it again.
    const rel = (f: { pose: Record<string, readonly number[]> }) => {
      const P = f.pose;
      const spine = Math.atan2(P.neck_01![2]! - P.pelvis![2]!, P.neck_01![1]! - P.pelvis![1]!);
      return Math.atan2(P.head_leaf![2]! - P.neck_01![2]!, P.head_leaf![1]! - P.neck_01![1]!) - spine;
    };
    const steady = createJayDriver(movement, speeds);
    const pushing = createJayDriver(movement, speeds);
    const look = { dx: 60, dy: -150 }; // text just ahead at head height, outlined
    let calm = 0;
    let worst = 0;
    for (let n = 0; n < 120; n++) {
      calm = rel(steady.step({ ...still, vx: 260, look }, 1 / 60));
      // His speed jitters across the walk/run line as each prop pushes back on his feet.
      worst = Math.max(worst, Math.abs(rel(pushing.step({ ...still, vx: n % 6 < 3 ? 260 : 120, look }, 1 / 60))));
    }
    expect(worst).toBeLessThan(Math.abs(calm) + 0.35); // within about 20° of the steady turn, never past it
  });
});

describe("Jay's paths", () => {
  it("hold any absolute M/L/Q/C/Z path as cubics", () => {
    expect(pathD(parsePath("M0 0 L30 0 Q30 30 0 30Z"))).toBe("M0 0 C10 0 20 0 30 0 C30 20 20 30 0 30 Z");
  });

  it("read relative commands and repeated coordinates", () => {
    expect(pathD(parsePath("M3 3 l3 0 3 3 q0 3 -3 3z"))).toBe("M3 3 C4 3 5 3 6 3 C7 4 8 5 9 6 C9 8 8 9 6 9 Z");
  });

  it("refuse commands his art never uses", () => {
    expect(() => parsePath("M0 0 a5 5 0 0 1 10 0")).toThrow();
    expect(() => parsePath("M0 0 L5")).toThrow();
  });
});

describe("Jay's look", () => {
  type Call = { name: string; args: unknown[] };
  let win: Window;
  let doc: Document;
  let box: HTMLElement;
  let calls: Call[];
  /** A recording 2D context: happy-dom paints nothing, so the test reads what was asked of it. */
  const fakeContext = () => {
    const gradient = () => ({ addColorStop: (...args: unknown[]) => calls.push({ name: "addColorStop", args }) });
    return new Proxy({} as Record<string, unknown>, {
      get: (t, k: string) => (k in t ? t[k] : k === "createLinearGradient" || k === "createRadialGradient" ? (...args: unknown[]) => (calls.push({ name: k, args }), gradient()) : (...args: unknown[]) => void calls.push({ name: k, args })),
      set: (t, k: string, v) => {
        t[k] = v;
        calls.push({ name: `=${k}`, args: [v] });
        return true;
      },
    });
  };
  beforeEach(() => {
    win = new Window({ url: "https://en.wikipedia.org/wiki/X" });
    doc = win.document as unknown as Document;
    box = doc.body.appendChild(doc.createElement("div"));
    calls = [];
    (win.HTMLCanvasElement.prototype as unknown as { getContext: () => unknown }).getContext = fakeContext;
  });
  const art = () => readJayArt((win as unknown as DomWindow), svg);
  const named = (name: string) => calls.filter((c) => c.name === name);
  const frame = () => {
    const i = calls.map((c) => c.name).lastIndexOf("clearRect");
    return calls.slice(i);
  };

  it("reads his art once: groups, gradients and clips", () => {
    const a = art();
    expect(a.art.tag).toBe("g");
    expect(a.grads.size).toBe(19);
    expect([...a.clips.keys()]).toEqual(["back-coat-clip", "sleeve-clip", "hatband-clip"]);
    expect(() => readJayArt((win as unknown as DomWindow), "<html></html>")).toThrow();
  });

  it("is one canvas in the box, hidden from screen readers", () => {
    const look = createJayLook(box, art(), jayRest(movement));
    expect(box.children.length).toBe(1);
    expect(box.firstElementChild).toBe(look.el);
    expect(look.el.localName).toBe("canvas");
    expect(look.el.getAttribute("aria-hidden")).toBe("true");
  });

  it("paints every motion with finite geometry, balanced, and moves his legs as he walks", () => {
    const look = createJayLook(box, art(), jayRest(movement));
    const d = createJayDriver(movement, speeds);
    look.draw(d.step(still, 1 / 60).pose, 1, "idle", 1 / 60);
    const curves = (f: Call[]) => f.filter((c) => c.name === "bezierCurveTo").map((c) => c.args);
    const standing = curves(frame());
    expect(standing.length).toBeGreaterThan(200);
    for (const i of [{ vx: 200 }, { vx: 420 }, { contact: "air", vy: -600 }, { contact: "ledge", side: 1, ledge: { dx: 8, dy: 46 } }, { posture: "crouch" }, { locomotion: "slide" }] as Partial<JayInput>[]) {
      for (let k = 0; k < 10; k++) {
        const f = d.step({ ...still, ...i }, 1 / 60);
        look.draw(f.pose, f.facing, f.motion, 1 / 60);
      }
      const f = frame();
      for (const c of f) for (const a of c.args) if (typeof a === "number") expect(Number.isFinite(a), `${c.name} ${JSON.stringify(i)}`).toBe(true);
      expect(f.filter((c) => c.name === "save").length).toBe(f.filter((c) => c.name === "restore").length);
      expect(f.filter((c) => c.name === "fill").length).toBeGreaterThan(60);
    }
    expect(curves(frame())).not.toEqual(standing);
  });

  it("mirrors for facing left and leaves the star pin off there", () => {
    const look = createJayLook(box, art(), jayRest(movement));
    const pose = jayRest(movement);
    look.draw(pose, 1, "idle", 0);
    const right = frame().filter((c) => c.name === "fill").length;
    look.draw(pose, -1, "idle", 0);
    expect(look.el.style.transform).toBe("scaleX(-1)");
    expect(frame().filter((c) => c.name === "fill").length).toBeLessThan(right);
    look.draw(pose, 1, "idle", 0);
    expect(look.el.style.transform).toBe("");
  });

  it("paints exactly what it painted before: every call, pinned over a run of motions", () => {
    // A speed-up must keep this hash; a change to how he looks updates it on purpose.
    const look = createJayLook(box, art(), jayRest(movement));
    const d = createJayDriver(movement, speeds);
    const script: [Partial<JayInput>, number][] = [
      [{}, 20], [{ vx: 200 }, 30], [{ vx: 420 }, 30], [{ vx: -220, facing: -1 }, 20], [{ contact: "air", vy: -600 }, 15],
      [{ contact: "ledge", side: 1, ledge: { dx: 8, dy: 46 } }, 15], [{ posture: "crouch" }, 10], [{ locomotion: "slide", vx: 300 }, 10], [{}, 20],
    ];
    let n = 0;
    for (const [i, frames] of script) for (let k = 0; k < frames; k++, n++) {
      const f = d.step({ ...still, ...i }, 1 / 60);
      const grip = n >= 40 && n < 70 ? { x: 30, y: 120, progress: (n - 40) / 30 } : undefined;
      const kick = n >= 150 && n < 170 ? { x: 40, y: 20, progress: (n - 150) / 20 } : undefined;
      look.draw(f.pose, f.facing, f.motion, 1 / 60, grip, kick);
    }
    let h = 0x811c9dc5;
    const text = (t: string) => { for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } };
    for (const c of calls) text(`${c.name}(${c.args.map((a) => (typeof a === "object" && a !== null ? "obj" : String(a))).join(",")})`);
    expect(calls.length).toBeGreaterThan(100_000);
    expect(h.toString(16)).toBe("9159ae49"); // 2026-12-30: his gait's speed falls over 0.1 s (ADR-029 decision 6, amended)
    // About 0.5 s alone, but it hashes some 10 million characters: under Turborepo's parallel test
    // run it took 3 s locally and 5.07 s on CI's runner (nightly of 2026-12-25), past Vitest's 5 s default.
  }, 30_000);

  it("sizes its pixels to the screen's density", () => {
    const look = createJayLook(box, art(), jayRest(movement));
    (win as unknown as { devicePixelRatio: number }).devicePixelRatio = 2;
    look.draw(jayRest(movement), 1, "idle", 0);
    expect(look.el.width).toBe(Math.ceil(1240 * JAY_PX_PER_UNIT * 2));
    expect(look.el.height).toBe(Math.ceil(1440 * JAY_PX_PER_UNIT * 2));
    expect(named("=width")).toEqual([]); // sizing is on the element, not the context
  });

  it("projects signed foot contacts at the same world scale as the driver", () => {
    const a = jayFootContact(0, 0, 264);
    const b = jayFootContact(0.1, -0.1, 264);
    expect((b[0] - a[0]) * JAY_PX_PER_UNIT).toBeCloseTo(0.1 / JAY_M_PER_PX, 6);
    expect((b[1] - a[1]) * JAY_PX_PER_UNIT).toBeCloseTo(0.1 / JAY_M_PER_PX, 6);
    const r = jayRest(movement);
    const len = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((v, k) => v - b[k]!));
    expect(275 / (len(r.thigh_l, r.calf_l) + len(r.calf_l, r.foot_l)) * JAY_PX_PER_UNIT).toBeCloseTo(1 / JAY_M_PER_PX, 6);
  });

  it("stands 220 px tall, hat tip to slippers", () => {
    expect(JAY_HEIGHT_PX).toBe(220);
    expect((1170 - 27) * JAY_PX_PER_UNIT).toBeCloseTo(220, 6);
  });

  it("puts his feet on the middle of the box's bottom", () => {
    const look = createJayLook(box, art(), jayRest(movement));
    look.place(18, 44);
    const left = parseFloat(look.el.style.left);
    const top = parseFloat(look.el.style.top);
    const w = parseFloat(look.el.style.width);
    const h = parseFloat(look.el.style.height);
    // The anchor (290, 1170) in a 1240 × 1440 window starting at (-330, -180).
    expect(left + (w * 620) / 1240).toBeCloseTo(9, 0);
    expect(top + (h * 1350) / 1440).toBeCloseTo(44, 0);
  });

  it("goes away entirely", () => {
    createJayLook(box, art(), jayRest(movement)).destroy();
    expect(box.children.length).toBe(0);
  });
});
